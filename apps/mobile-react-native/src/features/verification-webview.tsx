import { useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { documents } from "../api/operations";
import { config } from "../config";
import { Button, Dialog, Failure, Loading } from "../ui/components";

const turnstileUrl = config.origin + documents.turnstile;
const challengeBridge =
  "window.TurnstileChannel = {postMessage: function(token) { window.ReactNativeWebView.postMessage(token); }}; true;";

export function HumanVerification({
  done,
  close,
}: {
  done: (token: string) => void;
  close: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  return (
    <Dialog title="Human verification" close={close}>
      {failed ? (
        <Failure error="Human verification is currently unavailable." />
      ) : (
        <View style={{ height: 320 }}>
          {loading && <Loading label="Loading verification…" />}
          <WebView
            source={{ uri: turnstileUrl }}
            originWhitelist={["http://*", "https://*"]}
            injectedJavaScriptBeforeContentLoaded={challengeBridge}
            injectedJavaScript={challengeBridge}
            onShouldStartLoadWithRequest={(event) => {
              if (event.isTopFrame === false)
                return event.url.startsWith(
                  "https://challenges.cloudflare.com/",
                );
              return event.url === turnstileUrl;
            }}
            onMessage={({ nativeEvent }) => {
              if (
                nativeEvent.url === turnstileUrl &&
                /^[\w.-]{10,4096}$/.test(nativeEvent.data)
              )
                done(nativeEvent.data);
            }}
            onLoadEnd={() => setLoading(false)}
            onError={() => setFailed(true)}
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.url === turnstileUrl) setFailed(true);
            }}
            setSupportMultipleWindows={false}
            allowFileAccess={false}
          />
        </View>
      )}
      <Button label="Close" kind="secondary" onPress={close} />
    </Dialog>
  );
}

export function LegalDocument({ kind }: { kind: "terms" | "privacy" }) {
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const uri = config.origin + documents[kind];
  if (failed)
    return (
      <Failure
        error="Could not load this document."
        retry={() => {
          setFailed(false);
          setLoading(true);
          setAttempt(attempt + 1);
        }}
      />
    );
  return (
    <View style={{ flex: 1 }}>
      {loading && <Loading label="Loading document…" />}
      <WebView
        key={attempt}
        source={{ uri }}
        javaScriptEnabled={false}
        setSupportMultipleWindows={false}
        allowFileAccess={false}
        onLoadEnd={() => setLoading(false)}
        onError={() => setFailed(true)}
        onHttpError={({ nativeEvent }) => {
          if (nativeEvent.url === uri) setFailed(true);
        }}
      />
    </View>
  );
}
