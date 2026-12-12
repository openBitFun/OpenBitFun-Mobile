import { mount, View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { navigation } from "../navigation";
import { WelcomeScreen } from "../screens/Welcome";
import { SettingsModelScreen } from "../screens/SettingsScreens";

function WelcomeFlowApp() {
  return <NavStack state={navigation} style={{ flex: 1 }}>
    {route => route.name === "home"
      ? <NavPage headerVisible={false}><WelcomeScreen/></NavPage>
      : <NavPage headerVisible={false}>
        <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <SettingsModelScreen onboarding={route.name === "model_setup"}/>
        </View>
      </NavPage>}
  </NavStack>;
}

mount(WelcomeFlowApp);
