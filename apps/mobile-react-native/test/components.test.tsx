import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { View } from "react-native";
import { Button, Check, Failure, Field, Loading } from "../src/ui/components";

test("password visibility follows the accessible Show and Hide control", () => {
  render(<Field label="Password" password value="sample password" />);
  expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
  fireEvent.press(screen.getByRole("button", { name: "Show" }));
  expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(false);
  fireEvent.press(screen.getByRole("button", { name: "Hide" }));
  expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
});

test("checkbox gates the submit action", () => {
  const submit = jest.fn();
  function Form() {
    const [checked, setChecked] = useState(false);
    return (
      <>
        <Check
          label="I agree to the Terms of Service"
          checked={checked}
          onChange={setChecked}
        />
        <Button label="Create account" disabled={!checked} onPress={submit} />
      </>
    );
  }
  render(<Form />);
  fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.press(
    screen.getByRole("checkbox", { name: "I agree to the Terms of Service" }),
  );
  expect(screen.getByRole("checkbox", { checked: true })).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  expect(submit).toHaveBeenCalledTimes(1);
});

test("loading and failure present feedback and retry", () => {
  const retry = jest.fn();
  const result = render(
    <View>
      <Loading label="Loading conversation…" />
    </View>,
  );
  expect(screen.getByText("Loading conversation…")).toBeTruthy();
  result.rerender(
    <View>
      <Failure error="Could not load messages." retry={retry} />
    </View>,
  );
  expect(screen.getByText("Could not load messages.")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test("fields forward focus and blur events to the caller", () => {
  const onFocus = jest.fn();
  const onBlur = jest.fn();
  render(<Field label="Email" onFocus={onFocus} onBlur={onBlur} />);
  const field = screen.getByLabelText("Email");
  const event = { nativeEvent: { text: "test@example.com" } };
  fireEvent(field, "focus", event);
  expect(onFocus).toHaveBeenCalledWith(event);
  fireEvent(field, "blur", event);
  expect(onBlur).toHaveBeenCalledWith(event);
});
