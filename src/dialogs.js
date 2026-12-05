/** Closes a modal <dialog> when its backdrop (outside the box) is clicked. */
export function closeOnBackdropClick(dialog) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
