import { effect, keyboardFrame, openUrl, safeArea, signal, View, WebView, windowSize, type WebViewRef } from "nsh";
import { Button, Sheet } from "nsh/base";
import { hapticSelection } from "../store";
import { ControlIcon, Copy } from "../ui";
import { inAppAuthSession, isAuthCallbackUrl } from "../screens/accountSignIn";

function safeHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || "";
  } catch {
    return "";
  }
}

export function AuthWebSheet() {
  let webRef: WebViewRef | null = null;
  const currentHost = signal("");
  const loading = signal(false);
  const loadError = signal<string | null>(null);

  effect(() => {
    const active = inAppAuthSession();
    currentHost.set(active ? safeHost(active.url) : "");
    loadError.set(null);
    loading.set(!!active);
    if (!active) webRef = null;
  });

  const session = () => inAppAuthSession();
  const sheetHeight = () => Math.max(460, Math.round(windowSize().height - safeArea().top - 12));

  function handleNavUrl(rawUrl: string | undefined, active: NonNullable<ReturnType<typeof session>>) {
    if (!rawUrl) return;
    if (isAuthCallbackUrl(rawUrl)) {
      active.onCallback();
      return;
    }
    const host = safeHost(rawUrl);
    if (host) currentHost.set(host);
  }

  return <Sheet open={!!session()} side="bottom" closeOnSwipe={false} accessibilityLabel="登录 OpenBitFun"
    onOpenChange={e => { if (!e.open) session()?.onDismiss(); }}
    popupClass="bg-card rounded-t-3xl border-t border-border overflow-hidden"
    popupStyle={{ height: sheetHeight() }}>
    {session() ? (() => {
      const s = session()!;
      const subtitle = () => {
        const host = currentHost() || "auth.openbitfun.com";
        return loading() ? `${host} · 加载中…` : host;
      };
      return <View testID="auth-web-sheet" class="flex-1 bg-background"
        style={{ paddingBottom: keyboardFrame().height > 0 ? 0 : safeArea().bottom }}>
        <View class="px-4 py-3 bg-card border-b border-border flex-row items-center justify-between gap-2">
          <Button testID="auth-web-close" accessibilityLabel="关闭登录页"
            onPress={() => { hapticSelection(); s.onDismiss(); }}
            class="h-10 w-10 rounded-full bg-secondary items-center justify-center active:opacity-70">
            <ControlIcon name="close" size={17}/>
          </Button>
          <View class="flex-1 min-w-0 items-center gap-0.5">
            <Copy bold size={15} lines={1}>登录 OpenBitFun</Copy>
            <Copy size={11} muted lines={1}>
              {s.userCode ? `${subtitle()} · 验证码 ${s.userCode}` : subtitle()}
            </Copy>
          </View>
          <View class="flex-row items-center gap-1.5">
            <Button testID="auth-web-refresh" accessibilityLabel="刷新登录页"
              onPress={() => { hapticSelection(); loadError.set(null); webRef?.reload(); }}
              class="h-10 w-10 rounded-full bg-secondary items-center justify-center active:opacity-70">
              <ControlIcon name="refresh" size={16}/>
            </Button>
            <Button testID="auth-web-external" accessibilityLabel="外部浏览器打开"
              onPress={() => { hapticSelection(); void openUrl(s.url); }}
              class="min-h-10 px-3 rounded-full bg-secondary justify-center active:opacity-70">
              <Copy size={12} bold class="text-obf-link">外部打开</Copy>
            </Button>
          </View>
        </View>

        {loadError() ? <View class="mx-4 mt-3 rounded-2xl bg-obf-warning px-3.5 py-2.5 flex-row items-center justify-between gap-2">
          <Copy size={12} class="text-obf-warning-ink flex-1" lines={2}>{loadError()}</Copy>
          <View class="flex-row items-center gap-2">
            <Button onPress={() => { loadError.set(null); webRef?.reload(); }}
              class="min-h-8 px-2.5 rounded-full bg-card justify-center active:opacity-70">
              <Copy size={12} bold>重试</Copy>
            </Button>
            <Button onPress={() => void openUrl(s.url)}
              class="min-h-8 px-2.5 rounded-full bg-card justify-center active:opacity-70">
              <Copy size={12} bold class="text-obf-link">外部打开</Copy>
            </Button>
          </View>
        </View> : null}

        <WebView testID="auth-web-view"
          ref={node => { webRef = node; }}
          src={s.url}
          class="flex-1 bg-background"
          onLoadStart={e => {
            loading.set(true);
            loadError.set(null);
            handleNavUrl(e.url, s);
          }}
          onLoad={e => {
            loading.set(false);
            handleNavUrl(e.url, s);
          }}
          onNavigationStateChange={e => handleNavUrl(e.url, s)}
          onError={e => {
            const errUrl = (e as { url?: string }).url;
            if (isAuthCallbackUrl(errUrl)) {
              s.onCallback();
              return;
            }
            loading.set(false);
            loadError.set(e.message || "无法加载登录页，可尝试外部打开。");
          }}/>
      </View>;
    })() : null}
  </Sheet>;
}
