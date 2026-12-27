import {
  createNavigationContainerRef,
  type NavigationProp,
} from "@react-navigation/native";
import type { Call } from "../api/models";

export type Routes = {
  Welcome: undefined;
  Login: undefined;
  Signup: undefined;
  ForgotPassword: undefined;
  ResetPassword: { uid: string; token: string };
  VerifyEmail: { token?: string } | undefined;
  VerifyPhone: { phone?: string; name?: string; isRegistration?: string };
  AuthPrivacy: undefined;
  Home: undefined;
  Actions: undefined;
  Settings: undefined;
  Chat: undefined;
  Call: { call?: Call } | undefined;
  Profile: undefined;
  EditProfile: undefined;
  FAQ: undefined;
  Support: undefined;
  BugReport: undefined;
  Terms: undefined;
  PrivacyPolicy: undefined;
  PrivacyChoices: undefined;
  DeleteAccount: undefined;
  Subscriptions: undefined;
  Store: undefined;
  Payments: undefined;
  AddPayment: undefined;
  AccountVerifyEmail: { token?: string } | undefined;
  Gallery: undefined;
  Unknown: undefined;
};

export type AppNavigation = NavigationProp<Routes>;
export const navigation = createNavigationContainerRef<Routes>();
