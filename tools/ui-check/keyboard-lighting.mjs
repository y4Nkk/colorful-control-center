export function lightingEffect(scope, name) {
  return scope.getByRole("radiogroup", { name: "灯效", exact: true }).getByRole("radio", { name, exact: true });
}

export const keyboardColor = (scope, name) => scope.getByRole("group", { name, exact: true });
export const colorHex = editor => editor.getByRole("textbox", { name: "HEX", exact: true });

export async function setKeyboardColor(scope, name, value) {
  const hex = colorHex(keyboardColor(scope, name));
  await hex.fill(value);
  await hex.press("Tab");
}
