// Settings modal: every change is applied immediately and saved (debounced).

import { DEFAULTS, LIMITS, applySettings, sanitize, saveSettings } from './settings.js';

const FORMATTERS = {
  textWidth: (value) => `${value} caracteres`,
  fontSize: (value) => `${value} px`,
  lineHeight: (value) => Number(value).toFixed(1),
};

export class SettingsDialog {
  /**
   * @param {HTMLDialogElement} dialog
   * @param {object} options
   * @param {object} options.initial Sanitized settings.
   * @param {() => void} options.onApply Called after settings are applied.
   * @param {(error: Error) => void} options.onError Called when saving fails.
   */
  constructor(dialog, { initial, onApply, onError }) {
    this.dialog = dialog;
    this.form = dialog.querySelector('form');
    this.onApply = onApply;
    this.onError = onError;
    this.settings = initial;

    for (const [name, limits] of Object.entries(LIMITS)) {
      Object.assign(this.form.elements[name], limits);
    }

    this.form.addEventListener('input', () => this.update(this.readForm()));
    this.form.addEventListener('submit', (event) => event.preventDefault());
    dialog.querySelector('[data-action="reset"]').addEventListener('click', () => {
      this.update({ ...DEFAULTS });
      this.fillForm();
    });
    dialog.querySelector('[data-action="close"]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close(); // Backdrop click.
    });
  }

  show() {
    this.fillForm();
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** Replaces the current settings, e.g. once the server copy has loaded. */
  setSettings(settings) {
    this.settings = settings;
    if (this.dialog.open) this.fillForm();
  }

  readForm() {
    const { elements } = this.form;
    return sanitize({
      theme: elements.theme.value,
      textWidth: elements.textWidth.value,
      fontSize: elements.fontSize.value,
      fontFamily: elements.fontFamily.value,
      lineHeight: elements.lineHeight.value,
    });
  }

  fillForm() {
    for (const [name, value] of Object.entries(this.settings)) {
      this.form.elements[name].value = value;
    }
    this.updateOutputs();
  }

  updateOutputs() {
    for (const [name, format] of Object.entries(FORMATTERS)) {
      this.form.querySelector(`output[for="${name}"]`).textContent = format(this.settings[name]);
    }
  }

  update(settings) {
    this.settings = settings;
    applySettings(settings);
    this.updateOutputs();
    this.onApply();
    saveSettings(settings, this.onError);
  }
}
