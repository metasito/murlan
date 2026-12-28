// Compiled into a diagnostics build only (MurlanDiagnostics.podspec): the store build holds none of it.
#if MURLAN_DIAGNOSTICS
import Darwin
import Metal
import QuartzCore
import UIKit

/// What the phone tells an app about itself, once a second; and every screen refresh, every wait for a drawable and every drawable shown.
final class Meter: NSObject {
  static let shared = Meter()

  private let queue = DispatchQueue(label: "murlan.meter", qos: .utility)
  private let lock = NSLock()
  private var keep: (([[String: Any]]) -> Void)?
  private var timer: DispatchSourceTimer?
  private var observers: [NSObjectProtocol] = []
  private var threadMs: [String: Double] = [:]

  private var link: CADisplayLink?
  private var at: [Double] = []
  private var late: [Double] = []
  private var budget: [Double] = []

  private var measuring = false
  private var waitedAt: [Double] = []
  private var waited: [Double] = []
  private var shownAt: [Double] = []
  private var shownWide: [Double] = []

  static func now() -> Double { CACurrentMediaTime() * 1000 }

  /// On main.
  func start(_ keep: @escaping ([[String: Any]]) -> Void) {
    stop()
    _ = Self.drawablesTimed
    queue.sync {
      self.keep = keep
      self.threadMs = [:]
    }
    lock.lock()
    measuring = true
    lock.unlock()
    let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
    link.add(to: .main, forMode: .common)
    self.link = link
    let watched: [(Notification.Name, String)] = [
      (ProcessInfo.thermalStateDidChangeNotification, "thermal"),
      (UIApplication.didReceiveMemoryWarningNotification, "memoryWarning"),
      (Notification.Name.NSProcessInfoPowerStateDidChange, "lowPower"),
    ]
    observers = watched.map { name, what in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
        let info = ProcessInfo.processInfo
        self?.send([["k": "phoneEvent", "host": Self.now(), "what": what, "thermal": info.thermalState.rawValue, "lowPower": info.isLowPowerModeEnabled]])
      }
    }
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now(), repeating: 1)
    timer.setEventHandler { [weak self] in self?.sample() }
    timer.resume()
    self.timer = timer
  }

  /// On main. The refreshes are counted by a display link, which wakes the main thread sixty times a second over a still screen: off while rest is measured.
  func countRefreshes(_ on: Bool) { link?.isPaused = !on }

  /// On main.
  func stop() {
    timer?.cancel()
    timer = nil
    link?.invalidate()
    link = nil
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers = []
    lock.lock()
    measuring = false
    lock.unlock()
    flushLink()
    queue.sync {
      self.flushDrawables()
      self.keep = nil
    }
  }

  private func send(_ rows: [[String: Any]]) {
    queue.async { self.keep?(rows) }
  }

  // MARK: The screen's refreshes, on main

  @objc private func tick(_ link: CADisplayLink) {
    at.append(link.timestamp * 1000)
    late.append((CACurrentMediaTime() - link.timestamp) * 1000)
    budget.append((link.targetTimestamp - link.timestamp) * 1000)
    if at.count >= 120 { flushLink() }
  }

  private func flushLink() {
    guard let first = at.first else { return }
    let row: [String: Any] = ["k": "refreshes", "host": first, "at": at.map { $0 - first }, "late": late, "budget": budget]
    at = []
    late = []
    budget = []
    send([row])
  }

  // MARK: Drawables

  /// Times every canvas's `nextDrawable`, which blocks while the screen holds all of a layer's drawables; idle until a meter runs.
  private static let drawablesTimed: Bool = {
    #if targetEnvironment(simulator)
    return false
    #else
    let selector = #selector(CAMetalLayer.nextDrawable)
    guard let method = class_getInstanceMethod(CAMetalLayer.self, selector) else { return false }
    typealias Next = @convention(c) (CAMetalLayer, Selector) -> CAMetalDrawable?
    let original = unsafeBitCast(method_getImplementation(method), to: Next.self)
    let timed: @convention(block) (CAMetalLayer) -> CAMetalDrawable? = { layer in
      let from = Meter.now()
      let drawable = original(layer, selector)
      if Meter.shared.drew(from: from, until: Meter.now()), let drawable {
        let wide = Double(layer.drawableSize.width)
        drawable.addPresentedHandler { shown in Meter.shared.showed(at: shown.presentedTime * 1000, wide: wide) }
      }
      return drawable
    }
    method_setImplementation(method, imp_implementationWithBlock(timed))
    return true
    #endif
  }()

  private func drew(from: Double, until: Double) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard measuring else { return false }
    waitedAt.append(from)
    waited.append(until - from)
    return true
  }

  /// 0 stands for a drawable the screen never showed.
  private func showed(at: Double, wide: Double) {
    lock.lock()
    defer { lock.unlock() }
    guard measuring else { return }
    shownAt.append(at)
    shownWide.append(wide)
  }

  /// On `queue`.
  private func flushDrawables() {
    lock.lock()
    let (waitedAt, waited, shownAt, shownWide) = (self.waitedAt, self.waited, self.shownAt, self.shownWide)
    self.waitedAt = []
    self.waited = []
    self.shownAt = []
    self.shownWide = []
    lock.unlock()
    if let first = waitedAt.first {
      keep?([["k": "drawableWaits", "host": first, "at": waitedAt.map { $0 - first }, "ms": waited]])
    }
    if !shownAt.isEmpty {
      let base = Self.now()
      keep?([["k": "drawablesShown", "host": base, "at": shownAt.map { $0 == 0 ? 0 : $0 - base }, "wide": shownWide]])
    }
  }

  // MARK: Once a second, on `queue`

  private func sample() {
    let from = Self.now()
    flushDrawables()
    var row: [String: Any] = ["k": "meter", "host": from]
    if let vm = Self.task(TASK_VM_INFO, task_vm_info_data_t()) {
      row["footprintMb"] = Double(vm.phys_footprint) / 1_048_576
      row["peakMb"] = Double(vm.ledger_phys_footprint_peak) / 1_048_576
      row["graphicsMb"] = Double(vm.ledger_tag_graphics_footprint) / 1_048_576
      row["roomMb"] = Double(vm.limit_bytes_remaining) / 1_048_576
      row["compressedMb"] = Double(vm.compressed) / 1_048_576
    }
    if let power = Self.task(TASK_POWER_INFO_V2, task_power_info_v2_data_t()) {
      row["wakeups"] = Double(power.cpu_energy.task_interrupt_wakeups)
      row["idleWakeups"] = Double(power.cpu_energy.task_platform_idle_wakeups)
      row["gpuMs"] = Double(power.gpu_energy.task_gpu_utilisation) / 1_000_000
      #if arch(arm64)
      row["taskEnergyMj"] = Double(power.task_energy) / 1_000_000
      #endif
    }
    if let usage = Self.usage() {
      row["energyMj"] = Double(usage.ri_energy_nj) / 1_000_000
      row["billedMj"] = Double(usage.ri_billed_energy) / 1_000_000
      row["instructions"] = Double(usage.ri_instructions)
      row["cycles"] = Double(usage.ri_cycles)
      row["readMb"] = Double(usage.ri_diskio_bytesread) / 1_048_576
      row["writtenMb"] = Double(usage.ri_diskio_byteswritten) / 1_048_576
    }
    let threads = threadTimes()
    row["threads"] = threads.count
    row["tookMs"] = Self.now() - from
    keep?([row, ["k": "threads", "host": from, "ms": threads.filter { threadMs[$0.key] != $0.value }]])
    threadMs = threads
  }

  /// CPU ms so far of every live thread, keyed `id name`; the first is main.
  private func threadTimes() -> [String: Double] {
    var list: thread_act_array_t?
    var count: mach_msg_type_number_t = 0
    guard task_threads(mach_task_self_, &list, &count) == KERN_SUCCESS, let list else { return [:] }
    var out: [String: Double] = [:]
    for i in 0..<Int(count) {
      let port = list[i]
      if let id = Self.thread(port, THREAD_IDENTIFIER_INFO, thread_identifier_info_data_t()),
         let info = Self.thread(port, THREAD_EXTENDED_INFO, thread_extended_info_data_t()) {
        var raw = info.pth_name
        let name = withUnsafeBytes(of: &raw) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let said = i == 0 ? "main" : (name.isEmpty ? "unnamed" : name)
        out["\(id.thread_id) \(said)"] = Double(info.pth_user_time + info.pth_system_time) / 1_000_000
      }
      mach_port_deallocate(mach_task_self_, port)
    }
    vm_deallocate(mach_task_self_, vm_address_t(UInt(bitPattern: list)), vm_size_t(Int(count) * MemoryLayout<thread_act_t>.stride))
    return out
  }

  private static func task<T>(_ flavor: Int32, _ empty: T) -> T? {
    var info = empty
    var count = mach_msg_type_number_t(MemoryLayout<T>.size / MemoryLayout<integer_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(flavor), $0, &count)
      }
    }
    return kr == KERN_SUCCESS ? info : nil
  }

  private static func thread<T>(_ port: thread_act_t, _ flavor: Int32, _ empty: T) -> T? {
    var info = empty
    var count = mach_msg_type_number_t(MemoryLayout<T>.size / MemoryLayout<integer_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        thread_info(port, thread_flavor_t(flavor), $0, &count)
      }
    }
    return kr == KERN_SUCCESS ? info : nil
  }

  private typealias Usage = @convention(c) (Int32, Int32, UnsafeMutableRawPointer) -> Int32
  // Looked up by name: the iOS SDK has the struct and not libproc's header.
  private static let usageCall: Usage? = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "proc_pid_rusage").map { unsafeBitCast($0, to: Usage.self) }

  private static func usage() -> rusage_info_v6? {
    guard let usageCall else { return nil }
    var info = rusage_info_v6()
    let answer = withUnsafeMutablePointer(to: &info) { usageCall(getpid(), 6, UnsafeMutableRawPointer($0)) }
    return answer == 0 ? info : nil
  }

  // MARK: Asked for

  /// On main.
  static func phone() -> [String: Any] {
    var system = utsname()
    uname(&system)
    let model = withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    let home = URL(fileURLWithPath: NSHomeDirectory())
    let free = (try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? -1
    let screen = UIScreen.main
    return [
      "model": model,
      "system": UIDevice.current.systemVersion,
      "cores": ProcessInfo.processInfo.processorCount,
      "ramMb": Double(ProcessInfo.processInfo.physicalMemory) / 1_048_576,
      "freeDiskMb": free < 0 ? -1 : Double(free) / 1_048_576,
      "pixelsWide": Double(screen.nativeBounds.width),
      "pixelsHigh": Double(screen.nativeBounds.height),
      "maxFps": screen.maximumFramesPerSecond,
      "brightness": Double(screen.brightness),
      "sinceLaunchMs": sinceLaunchMs(),
      "drawablesTimed": drawablesTimed,
    ]
  }

  private static func sinceLaunchMs() -> Double {
    var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    guard sysctl(&mib, u_int(mib.count), &info, &size, nil, 0) == 0 else { return -1 }
    let start = info.kp_proc.p_un.__p_starttime
    return Date().timeIntervalSince1970 * 1000 - (Double(start.tv_sec) * 1000 + Double(start.tv_usec) / 1000)
  }

  /// Every layer in the app's windows and the decoded pictures they hold. On main; it walks the whole tree, so never inside a measured moment.
  static func census() -> [String: Any] {
    var layers = 0, views = 0, masked = 0, clippedRound = 0, looseShadows = 0, canvases = 0
    var pictures: [ObjectIdentifier: Double] = [:]
    func walk(_ layer: CALayer) {
      layers += 1
      if layer.delegate is UIView { views += 1 }
      if layer.mask != nil { masked += 1 }
      if layer.masksToBounds, layer.cornerRadius > 0 { clippedRound += 1 }
      if layer.shadowOpacity > 0, layer.shadowPath == nil { looseShadows += 1 }
      if layer is CAMetalLayer { canvases += 1 }
      if let contents = layer.contents, CFGetTypeID(contents as CFTypeRef) == CGImage.typeID {
        let image = contents as! CGImage
        pictures[ObjectIdentifier(image)] = Double(image.bytesPerRow * image.height) / 1_048_576
      }
      layer.sublayers?.forEach(walk)
    }
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes { scene.windows.forEach { walk($0.layer) } }
    return [
      "layers": layers, "views": views, "masked": masked, "clippedRound": clippedRound, "looseShadows": looseShadows, "canvases": canvases,
      "pictures": pictures.count, "picturesMb": pictures.values.reduce(0, +),
    ]
  }

  static let reportFile = FileManager.default.temporaryDirectory.appendingPathComponent("murlan-phone-test.ndjson")
}
#endif
