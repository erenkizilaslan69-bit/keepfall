// The game's confirm / warning dialog: as big as what it says (no fixed big box), in the middle of the screen; the title ribbon, the text and the
// buttons are centred, the buttons side by side at the bottom — the backing-out one on the left, the doing one on the right.
// Colours of the buttons follow the one rule (ui/button-roles.css): role 'go' green, 'exit' red, none wood.
import { esc } from '../format';
import './dialog.css';

export interface DialogButton { act: string; label: string; role?: 'go' | 'exit' }
export interface DialogOptions {
  title: string;
  /** the colour of the title ribbon */
  ribbon?: 'red' | 'blue' | 'yellow';
  /** plain text (escaped) — or html when `html` is set */
  text: string;
  html?: boolean;
  /** left to right: the "no / back out" one first, the "yes / do it" one last */
  buttons: DialogButton[];
  /** extra classes on the overlay (e.g. 'settings-overlay', so other code knows a dialog is up) */
  overlayClass?: string;
  role?: 'alertdialog' | 'dialog';
}

/** Puts the dialog on the page; `onAct` gets the pressed button's act (and 'outside' for a click beside the box). Returns the overlay. */
export function showDialog(o: DialogOptions, onAct: (act: string, overlay: HTMLElement) => void): HTMLElement {
  const overlay = document.createElement('div');
  overlay.className = `guide-overlay kf-dialog-overlay${o.overlayClass ? ` ${o.overlayClass}` : ''}`;
  overlay.innerHTML = `
    <div class="kf-dialog paper" role="${o.role ?? 'alertdialog'}" aria-label="${esc(o.title)}">
      <div class="ribbon ribbon-${o.ribbon ?? 'red'} kf-dialog-title">${esc(o.title)}</div>
      <p class="kf-dialog-text">${o.html ? o.text : esc(o.text)}</p>
      <div class="kf-dialog-buttons">${o.buttons.map((b) => `<button class="btn${b.role ? ` btn-${b.role}` : ''}" data-act="${esc(b.act)}">${esc(b.label)}</button>`).join('')}</div>
    </div>`;
  overlay.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act) onAct(act, overlay);
    else if (t === overlay) onAct('outside', overlay);
  });
  document.body.appendChild(overlay);
  overlay.querySelector<HTMLButtonElement>('.kf-dialog-buttons .btn:last-child')?.focus({ preventScroll: true });
  return overlay;
}
