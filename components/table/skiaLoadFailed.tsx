import { Component, type ReactNode } from "react";

/** When the Skia chunk itself cannot load, what stands under it stays and the table plays on. */
export class SkiaLoadFailed extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail?.();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
