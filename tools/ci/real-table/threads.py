#!/usr/bin/env python3
"""threads.py <out.ndjson> <command regex>: every 200 ms, the CPU time of each thread, the wake-ups and the memory of each matching process (macOS)."""
import ctypes, json, re, subprocess, sys, time

lib = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True)
PROC_PIDTHREADINFO, PROC_PIDLISTTHREADS, RUSAGE_INFO_V4 = 5, 6, 4


class ThreadInfo(ctypes.Structure):
    _fields_ = [("user", ctypes.c_uint64), ("system", ctypes.c_uint64)] + [
        (n, ctypes.c_int32) for n in ("usage", "policy", "state", "flags", "sleep", "curpri", "priority", "maxpri")
    ] + [("name", ctypes.c_char * 64)]


def threads(pid):
    ids = (ctypes.c_uint64 * 1024)()
    n = lib.proc_pidinfo(pid, PROC_PIDLISTTHREADS, ctypes.c_uint64(0), ids, ctypes.sizeof(ids))
    out = {}
    for i in range(max(0, n) // 8):
        t = ThreadInfo()
        if lib.proc_pidinfo(pid, PROC_PIDTHREADINFO, ctypes.c_uint64(ids[i]), ctypes.byref(t), ctypes.sizeof(t)) > 0:
            out[f"{t.name.decode(errors='replace') or 'unnamed'}#{ids[i]:x}"] = [round((t.user + t.system) / 1e6, 2), t.priority]
    return out


def usage(pid):
    buf = (ctypes.c_uint64 * 64)()
    if lib.proc_pid_rusage(pid, RUSAGE_INFO_V4, ctypes.byref(buf)) != 0:
        return {}
    v = buf[2:]
    return {"wakeups": v[2] + v[3], "footprintMb": round(v[7] / 1048576, 1), "instructions": v[29], "cycles": v[30], "energyNj": v[31]}


def matching(pattern):
    rows = subprocess.run(["ps", "-axo", "pid=,command="], capture_output=True, text=True).stdout.splitlines()
    found = {}
    for row in rows:
        pid, _, command = row.strip().partition(" ")
        if pattern.search(command) and not re.search(r"threads\.py|web\.mjs|/node ", command):
            kind = re.search(r"--type=([\w-]+)", command)
            exe = re.sub(r" --?\w.*", "", command).rsplit("/", 1)[-1]
            found[int(pid)] = f"{exe}{':' + kind.group(1) if kind else ''}"
    return found


def main():
    pattern, seen, listed = re.compile(sys.argv[2]), {}, 0
    with open(sys.argv[1], "a", buffering=1) as out:
        while True:
            now = time.time()
            if now - listed > 1.5:
                seen, listed = matching(pattern), now
            for pid, name in seen.items():
                t = threads(pid)
                if t:
                    out.write(json.dumps({"wall": round(time.time() * 1000), "pid": pid, "name": name, **usage(pid), "threads": t}) + "\n")
            time.sleep(max(0.0, 0.2 - (time.time() - now)))


main()
