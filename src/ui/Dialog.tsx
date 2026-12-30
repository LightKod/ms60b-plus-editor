import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";

export function Dialog(props: { title: string; onClose: () => void; wide?: boolean; children: ComponentChildren; footer?: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} class={props.wide ? "wide" : ""} aria-label={props.title}
      onCancel={e => { e.preventDefault(); props.onClose(); }}
      onMouseDown={e => { if (e.target === ref.current) props.onClose(); }}>
      <div class="dialog-box">
        <header><h2>{props.title}</h2><button class="quiet" aria-label="Close" onClick={props.onClose}>✕</button></header>
        <div class="dialog-body">{props.children}</div>
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </dialog>
  );
}
