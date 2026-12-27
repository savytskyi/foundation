interface LeadFormHandlers {
  /** Called after the server accepted the form. */
  onSuccess: (form: HTMLFormElement) => void;
  onFailure?: (form: HTMLFormElement) => void;
}

const setLoading = (form: HTMLFormElement, isLoading: boolean): void => {
  const button = form.querySelector<HTMLButtonElement>("button[type='submit']");

  if (button) {
    button.disabled = isLoading;
    button.textContent = button.getAttribute(isLoading ? "data-loading-label" : "data-idle-label");
  }
};

const setError = (form: HTMLFormElement, message: string): void => {
  const error = form.querySelector<HTMLElement>("[data-form-error]");

  if (error) {
    error.textContent = message;
    error.classList.toggle("hidden", !message);
  }
};

const readMessage = async (response: Response): Promise<string | undefined> => {
  const payload: unknown = await response.json().catch(() => null);
  const message = (payload as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : undefined;
};

/** Submits a form in the background. Without JavaScript the same form is posted normally. */
export const enhanceLeadForm = (form: HTMLFormElement, { onSuccess, onFailure }: LeadFormHandlers): void => {
  const failureMessage = form.dataset.failureMessage ?? "";

  form.addEventListener("input", () => setError(form, ""));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setError(form, "");
    setLoading(form, true);

    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new FormData(form),
      });

      if (response.ok) {
        onSuccess(form);
        return;
      }

      setError(form, (await readMessage(response)) ?? failureMessage);
    } catch {
      setError(form, failureMessage);
    } finally {
      setLoading(form, false);
    }

    // The browser drops the focus of a disabled button.
    form.querySelector<HTMLButtonElement>("button[type='submit']")?.focus();
    onFailure?.(form);
  });
};
