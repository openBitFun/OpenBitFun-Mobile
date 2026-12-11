import { useState } from "react";
import { useI18n } from "../i18n";
import {
  MobileIconButton,
  MobileMiniAppCard,
  MobileSidebar,
  MobileSidebarChildRow,
  MobileSidebarEntryRow,
  MobileSidebarHeader,
  MobileSidebarSectionLabel,
  MobileSidebarSessionRow,
  MobileSidebarToolsFooter,
  MobileSidebarWorkspaceRow,
  ThemeRoot,
  type ColorScheme,
  type ContrastMode,
  type DensityMode,
  type TokenOverrides,
} from "@openbitfun/ui/mobile";
import { Icon } from "@openbitfun/ui/mobile";
import { MobileConversationExample, PhonePageHeader, PhoneSidebarButton, PhoneStatusBar } from "./LiveComponentExamples";

type MobileSceneTheme = {
  colorScheme: ColorScheme;
  contrast: ContrastMode;
  density: DensityMode;
  tokenOverrides?: TokenOverrides;
};

export function MobileHomeScene(props: MobileSceneTheme) {
  const { t } = useI18n();
  return <ThemeRoot className="design-phone-frame" {...props}>
    <div className="design-phone-screen" data-shell="home">
      <PhoneStatusBar />
      <PhoneSidebarButton />
      <div className="design-phone-body design-mobile-home-scene">
        <div className="design-mobile-home-inner">
          <img src="/assets/openbitfun-mark.svg" alt="" className="design-mobile-home-mark" draggable={false} />
          <div className="design-mobile-home-title">{t("scenes.mobile.home.greeting")}</div>
        </div>
      </div>
      <div className="design-phone-dock"><MobileConversationExample name="MobileComposer" state="collapsed" /></div>
      <div className="design-phone-gesture" />
    </div>
  </ThemeRoot>;
}

export function MobileMiniAppScene(props: MobileSceneTheme) {
  const { t } = useI18n();
  return <ThemeRoot className="design-phone-frame" {...props}>
    <div className="design-phone-screen" data-shell="page">
      <PhoneStatusBar />
      <PhonePageHeader title={t("scenes.mobile.miniApp.title")} trailing={<button type="button" className="design-phone-header-action" aria-label={t("scenes.mobile.miniApp.viewToggle")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
      </button>} />
      <div className="design-phone-body design-mobile-miniapp-list">
        {(["gomoku", "regex", "divination"] as const).map(key => {
          const asset = key === "gomoku" ? "gomoku" : key === "regex" ? "regex-playground" : "daily-divination";
          return <MobileMiniAppCard key={key} title={t(`scenes.mobile.miniApp.${key}`)} description={t(`scenes.mobile.miniApp.${key}Desc`)} media={<img src={`/assets/${asset}.webp`} alt="" draggable={false} />} />;
        })}
      </div>
      <div className="design-phone-gesture" />
    </div>
  </ThemeRoot>;
}

export function MobileSidebarScene(props: MobileSceneTheme) {
  const { t } = useI18n();
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<Record<string, boolean>>({});
  const toggleWorkspace = (name: string) => setExpandedWorkspaces(current => ({ ...current, [name]: !current[name] }));
  const workspaceNames = [t("scenes.mobile.sidebar.workspace1"), t("scenes.mobile.sidebar.workspace2"), t("scenes.mobile.sidebar.workspace3")];
  return <ThemeRoot className="design-phone-frame" {...props}>
    <div className="design-phone-screen design-mobile-sidebar-scene" data-shell="home" data-color-scheme={props.colorScheme}>
      <PhoneStatusBar />
      <div className="design-phone-body design-mobile-home-scene" aria-hidden="true">
        <div className="design-mobile-home-inner">
          <img src="/assets/openbitfun-mark.svg" alt="" className="design-mobile-home-mark" draggable={false} />
          <div className="design-mobile-home-title">{t("scenes.mobile.home.greeting")}</div>
        </div>
      </div>
      <div className="design-phone-scrim" aria-hidden="true" />
      <div className="design-mobile-sidebar-drawer">
        <MobileSidebar
          header={<MobileSidebarHeader brand={t("scenes.mobile.sidebar.brand")} trailing={<MobileIconButton icon={<Icon name="search" />} aria-label={t("scenes.mobile.sidebar.search")} />} />}
          footer={<MobileSidebarToolsFooter leading={t("scenes.mobile.sidebar.tools")} onSettingsClick={() => undefined} onToolsClick={() => undefined} settingsLabel={t("scenes.mobile.sidebar.settings")} />}
        >
          <div className="design-mobile-sidebar-scroll">
            <MobileSidebarEntryRow icon={<img src="/assets/bitfun-mascot.svg" alt="" draggable={false} />} label={t("scenes.mobile.sidebar.assistant")} />
            <MobileSidebarEntryRow icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3.2" y="3.2" width="7.6" height="7.6" rx="2.2" /><circle cx="17" cy="7" r="3.8" /><rect x="3.2" y="13.2" width="7.6" height="7.6" rx="3.8" /><circle cx="17" cy="17" r="3.8" /></svg>} label={t("scenes.mobile.sidebar.miniApps")} />
            <MobileSidebarSectionLabel action={<button type="button" aria-label={t("scenes.mobile.sidebar.addWorkspace")} className="design-mobile-sidebar-add"><Icon name="plus" /></button>}>{t("scenes.mobile.sidebar.workspace")}</MobileSidebarSectionLabel>
            {workspaceNames.map(name => <MobileSidebarWorkspaceRow key={name} expanded={Boolean(expandedWorkspaces[name])} label={name} onExpandChange={() => toggleWorkspace(name)}><MobileSidebarChildRow label={t("scenes.mobile.sidebar.childRemote")} /><MobileSidebarChildRow label={t("scenes.mobile.sidebar.childLocal")} /></MobileSidebarWorkspaceRow>)}
            <MobileSidebarSectionLabel className="design-mobile-sidebar-recent-label">{t("scenes.mobile.sidebar.recent")}</MobileSidebarSectionLabel>
            <MobileSidebarSessionRow label={t("scenes.mobile.sidebar.session1")} status="running" time="2m" />
            <MobileSidebarSessionRow label={t("scenes.mobile.sidebar.session2")} time="1h" />
            <MobileSidebarSessionRow label={t("scenes.mobile.sidebar.session3")} time="3h" />
            <MobileSidebarSessionRow label={t("scenes.mobile.sidebar.session4")} status="error" time="1d" />
            <MobileSidebarSessionRow label={t("scenes.mobile.sidebar.session5")} time="2d" />
          </div>
        </MobileSidebar>
      </div>
      <div className="design-phone-gesture" />
    </div>
  </ThemeRoot>;
}

export function MobileSceneGallery(props: MobileSceneTheme) {
  const { t } = useI18n();
  return <div className="design-mobile-scenes" role="img" aria-label={t("scenes.mobile.label")}>
    <MobileHomeScene {...props} />
    <MobileMiniAppScene {...props} />
    <MobileSidebarScene {...props} />
  </div>;
}
