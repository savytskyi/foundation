import { useColorScheme } from "react-native";

export const layout = {
  tablet: 768,
  content: 760,
  form: 480,
  touch: 48,
  radius: 24,
  gap: 16,
};

const light = {
  dark: false,
  background: "#F4F4ED",
  surface: "#FFFFFF",
  mutedSurface: "#EBEEE6",
  text: "#19251E",
  muted: "#526258",
  border: "#D7DFD4",
  primary: "#225740",
  onPrimary: "#FFFFFF",
  accent: "#E0EDDF",
  danger: "#A3313A",
  success: "#186242",
  overlay: "#10201985",
  feature: "#162D24",
  onFeature: "#F7FAF1",
  featureMuted: "#BACDC0",
  highlight: "#D9F58F",
  onHighlight: "#213520",
  accentWarm: "#F4E9D1",
};
type Theme = typeof light;
const dark: Theme = {
  dark: true,
  background: "#111A15",
  surface: "#19271F",
  mutedSurface: "#25362C",
  text: "#F1F6EC",
  muted: "#B2C4B7",
  border: "#35483D",
  primary: "#B7E2BE",
  onPrimary: "#192B20",
  accent: "#2A4534",
  danger: "#FFB0B5",
  success: "#A9E3BD",
  overlay: "#060E09B3",
  feature: "#213D30",
  onFeature: "#F7FAF1",
  featureMuted: "#C0D4C5",
  highlight: "#D9F58F",
  onHighlight: "#213520",
  accentWarm: "#493D28",
};

export function useTheme() {
  return useColorScheme() === "dark" ? dark : light;
}
