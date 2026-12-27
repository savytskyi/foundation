// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { enhanceLeadForm } from "../../src/lib/leadFormClient";
import { rememberSubmittedForm, takeSubmittedForm } from "../../src/lib/submittedForm";

const fetchMock = vi.fn();
const onSuccess = vi.fn();
const onFailure = vi.fn();

const submit = async () => {
  const form = document.querySelector("form") as HTMLFormElement;
  enhanceLeadForm(form, { onSuccess, onFailure });
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(form.querySelector("button")?.disabled).toBe(true);
  await vi.waitFor(() => expect(form.querySelector("button")?.disabled).toBe(false));
  return form;
};

describe("lead form in the browser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    document.body.innerHTML = `
      <form action="/api/contact" data-failure-message="Try later">
        <input name="email" value="a@example.com" />
        <p class="hidden" data-form-error></p>
        <button type="submit" data-idle-label="Send" data-loading-label="Sending">Send</button>
      </form>`;
  });

  it("submits the fields and reports success", async () => {
    fetchMock.mockResolvedValue(Response.json({ message: "ok" }));
    const form = await submit();

    expect(onSuccess).toHaveBeenCalledWith(form);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it.each([
    ["the server's message", () => Promise.resolve(Response.json({ message: "Bad email" }, { status: 400 })), "Bad email"],
    ["a general message for other answers", () => Promise.resolve(new Response("<html>", { status: 502 })), "Try later"],
    ["a general message when offline", () => Promise.reject(new TypeError("offline")), "Try later"],
  ])("shows %s", async (_name, answer, message) => {
    fetchMock.mockImplementation(answer);
    const form = await submit();
    const error = form.querySelector("[data-form-error]");

    expect(error?.textContent).toBe(message);
    expect(error?.classList.contains("hidden")).toBe(false);
    expect(document.activeElement).toBe(form.querySelector("button"));
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();

    form.dispatchEvent(new Event("input"));
    expect(error?.classList.contains("hidden")).toBe(true);
  });

  it("works with a form that has only fields", async () => {
    fetchMock.mockResolvedValue(Response.json({ message: 5 }, { status: 400 }));
    document.body.innerHTML = '<form action="/api/contact"></form>';
    const form = document.querySelector("form") as HTMLFormElement;
    enhanceLeadForm(form, { onSuccess });
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("does not fail when storage is blocked", () => {
    for (const method of ["getItem", "setItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    }

    expect(() => rememberSubmittedForm("contact_form")).not.toThrow();
    expect(takeSubmittedForm()).toBeNull();
  });

  it("counts a submission once on the thank-you page", () => {
    expect(takeSubmittedForm()).toBeNull();
    rememberSubmittedForm("contact_form");
    expect(takeSubmittedForm()).toBe("contact_form");
    expect(takeSubmittedForm()).toBeNull();
  });
});
