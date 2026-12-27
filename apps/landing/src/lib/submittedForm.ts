const STORAGE_KEY = "landing-template:submitted-form";

/** Passes the name of an accepted form to the thank-you page, which reports it once. */
export const rememberSubmittedForm = (form: string): void => {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, form);
  } catch {
    // Storage is blocked: the submission is then not counted.
  }
};

export const takeSubmittedForm = (): string | null => {
  try {
    const form = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    return form;
  } catch {
    return null;
  }
};
