import { Image } from "react-native";

import appsOutline from "../../assets/ui-icons/apps-outline.png";
import arrowBackOutline from "../../assets/ui-icons/arrow-back-outline.png";
import arrowForwardOutline from "../../assets/ui-icons/arrow-forward-outline.png";
import bagHandleOutline from "../../assets/ui-icons/bag-handle-outline.png";
import bugOutline from "../../assets/ui-icons/bug-outline.png";
import calendarOutline from "../../assets/ui-icons/calendar-outline.png";
import cameraOutline from "../../assets/ui-icons/camera-outline.png";
import chatbubbleEllipsesOutline from "../../assets/ui-icons/chatbubble-ellipses-outline.png";
import checkmarkCircleOutline from "../../assets/ui-icons/checkmark-circle-outline.png";
import chevronForward from "../../assets/ui-icons/chevron-forward.png";
import createOutline from "../../assets/ui-icons/create-outline.png";
import diamondOutline from "../../assets/ui-icons/diamond-outline.png";
import documentTextOutline from "../../assets/ui-icons/document-text-outline.png";
import helpCircleOutline from "../../assets/ui-icons/help-circle-outline.png";
import homeOutline from "../../assets/ui-icons/home-outline.png";
import layersOutline from "../../assets/ui-icons/layers-outline.png";
import lockClosedOutline from "../../assets/ui-icons/lock-closed-outline.png";
import logOutOutline from "../../assets/ui-icons/log-out-outline.png";
import mailOutline from "../../assets/ui-icons/mail-outline.png";
import menuOutline from "../../assets/ui-icons/menu-outline.png";
import optionsOutline from "../../assets/ui-icons/options-outline.png";
import personOutline from "../../assets/ui-icons/person-outline.png";
import settingsOutline from "../../assets/ui-icons/settings-outline.png";
import shieldCheckmarkOutline from "../../assets/ui-icons/shield-checkmark-outline.png";
import sparklesOutline from "../../assets/ui-icons/sparkles-outline.png";
import timeOutline from "../../assets/ui-icons/time-outline.png";
import trashOutline from "../../assets/ui-icons/trash-outline.png";
import walletOutline from "../../assets/ui-icons/wallet-outline.png";

const icons = {
  "apps-outline": appsOutline,
  "arrow-back-outline": arrowBackOutline,
  "arrow-forward-outline": arrowForwardOutline,
  "bag-handle-outline": bagHandleOutline,
  "bug-outline": bugOutline,
  "calendar-outline": calendarOutline,
  "camera-outline": cameraOutline,
  "chatbubble-ellipses-outline": chatbubbleEllipsesOutline,
  "checkmark-circle-outline": checkmarkCircleOutline,
  "chevron-forward": chevronForward,
  "create-outline": createOutline,
  "diamond-outline": diamondOutline,
  "document-text-outline": documentTextOutline,
  "help-circle-outline": helpCircleOutline,
  "home-outline": homeOutline,
  "layers-outline": layersOutline,
  "lock-closed-outline": lockClosedOutline,
  "log-out-outline": logOutOutline,
  "mail-outline": mailOutline,
  "menu-outline": menuOutline,
  "options-outline": optionsOutline,
  "person-outline": personOutline,
  "settings-outline": settingsOutline,
  "shield-checkmark-outline": shieldCheckmarkOutline,
  "sparkles-outline": sparklesOutline,
  "time-outline": timeOutline,
  "trash-outline": trashOutline,
  "wallet-outline": walletOutline,
} as const;

export type IconName = keyof typeof icons;

export function Icon({
  name,
  size = 22,
  color,
}: {
  name: IconName;
  size?: number;
  color: string;
}) {
  return (
    <Image
      accessible={false}
      aria-hidden
      source={icons[name]}
      style={{ width: size, height: size, tintColor: color }}
    />
  );
}
