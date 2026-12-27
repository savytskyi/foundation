import { useColorScheme } from "react-native";

export const layout = {
  tablet: 768,
  content: 760,
  form: 480,
  touch: 48,
  radius: 14,
  gap: 16,
};

const light = {
  dark: false,
  background: "#F5F7FA",
  surface: "#FFFFFF",
  mutedSurface: "#EDF1F6",
  text: "#152233",
  muted: "#4D6073",
  border: "#CCD5E0",
  primary: "#1445A2",
  onPrimary: "#FFFFFF",
  accent: "#E1EAFC",
  danger: "#AA2333",
  success: "#20664E",
  overlay: "#101D3490",
};
type Theme = typeof light;
const dark: Theme = {
  dark: true,
  background: "#101721",
  surface: "#182330",
  mutedSurface: "#233141",
  text: "#F1F5FB",
  muted: "#ADBDD0",
  border: "#43546A",
  primary: "#A9C6FF",
  onPrimary: "#08234C",
  accent: "#223A61",
  danger: "#FFA4AE",
  success: "#88DDB6",
  overlay: "#060B15B0",
};

export function useTheme() {
  return useColorScheme() === "dark" ? dark : light;
}
