import type { CanvasKit, GrDirectContext, Surface, WebGLContextHandle } from "canvaskit-wasm";

export type ContextKit = Pick<CanvasKit, "GetWebGLContext" | "MakeWebGLContext" | "MakeRenderTarget" | "deleteContext">;

interface Context {
  handle: WebGLContextHandle;
  gr: GrDirectContext;
  lost: () => boolean;
}

function open(ck: ContextKit, canvas: OffscreenCanvas): Context | null {
  const handle = ck.GetWebGLContext(canvas);
  const gr = handle ? ck.MakeWebGLContext(handle) : null;
  const gl = gr && (canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  if (gr && gl) return { handle, gr, lost: () => gl.isContextLost() };
  gr?.delete();
  if (handle) ck.deleteContext(handle);
  return null;
}

function close(ck: ContextKit, { handle, gr }: Context) {
  gr.releaseResourcesAndAbandonContext();
  gr.delete();
  ck.deleteContext(handle);
}

/** Render targets for every offscreen bake, all on one WebGL context opened on `canvas()` at the first call and again only once that one is lost; `null` where none opens. */
export function oneContext(ck: ContextKit, canvas: () => OffscreenCanvas): (width: number, height: number) => Surface | null {
  let context: Context | null | undefined;
  return (width, height) => {
    if (context?.lost()) {
      close(ck, context);
      context = undefined;
    }
    if (context === undefined) context = open(ck, canvas());
    return context && ck.MakeRenderTarget(context.gr, width, height);
  };
}
