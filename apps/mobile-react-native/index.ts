import "react-native-url-polyfill/auto";
import { registerRootComponent } from "expo";
import { registerGlobals } from "@livekit/react-native";
import App from "./src/App";
import { registerPushHandlers } from "./src/native/push";

registerGlobals();
registerPushHandlers();
registerRootComponent(App);
