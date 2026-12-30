# 移动消息通知与社区离线推送

## 客户端已接入的行为

iOS、Android 和 HarmonyOS 的设置入口为「我的 → 通知与数据」。默认只显示应用内提醒。开启「系统通知」时申请本机权限，系统预览默认隐藏名字和正文。私信、提及、助理可以分开控制。免打扰暂停新提醒和振动，保留会话未读。Android 启动器可能只显示通知圆点。

- 消息列表先展示本机缓存。首次成功获取的服务端索引和助理快照建立基线，历史未读计入会话，避免一次弹出多条旧消息。后续轮询按会话游标和已读位置判断新消息，完整重拉也适用。Relay 只处理实时入站事件，毕方回复完成时提醒一次。
- 正在阅读相同会话时不弹横幅。前台点击横幅或通知中心的动态直达来源会话。只有实际打开会话才能上报已读。「通知标为已读」只清理本机动态、纸条、留言和对应系统通知。
- 开启系统通知并获得权限后，客户端为当前登录注册设备。三端共用偏好与回执。设置页显示当前状态。接通后，前台继续使用应用横幅，社区后台提醒由远程通道负责。未接通时保留本地通知。Relay 和本机任务仍依赖应用运行。
- 安装标识由客户端随机生成。系统 token 在原生侧登记，JS 获取轮换标记和点击事件编号。签出由社区撤销会话及关联设备，关闭提醒会主动注销安装。离线提醒只显示通用文案。打开后用当前账号核验编号，失效时显示消息列表。点击不会强制接管其他端 IM 连接。
- 前台每 20 秒续租并批量上报已收取的消息 ID，退后台立即释放，非正常退出的租期最长 45 秒。普通消息按 OpenIM 已读位置过滤，助理提醒按已打开的源消息 ID 取消后续投递。已送到其他设备通知中心的条目可能保留。

## 社区配套

社区工作分支 `wgq/mobile-offline-push` 基于 `3a59aaa`，服务说明见社区仓库的 `deploy/push/README.md`。需要后端、内网网关和独立 worker。默认未开启任何真实渠道。移动端登录支持自动续期，原有网页会话仍为 12 小时。仅向正式社区或构建时显式指定的 `BIFANG_PUSH_ORIGIN` 注册设备。

## 长期登录

新版客户端在配套社区完成一次授权后取得设备独立的续期凭据。旧版签发的 Cookie 仍可用到原来的到期时间，届时须重新授权一次。网页端登录时长不变。

- 原生层在访问凭据到期前 10 分钟开始按需续期。重启先展示本地缓存。状态、消息、附件和推送请求共用续期结果，凭据不会返回 JS。会话轮换不改变缓存归属，也不会强制抢回其他端的 IM 连接。
- 登录闲置期限为 90 天，每次成功续期顺延，首次授权起最长 365 天。应用挂起时社区可继续向已注册设备投递。收到推送本身不会延长授权。
- 续期遇到断网或临时错误时保留登录和缓存。客户端先在应用私有存储中保存下一份随机凭据，恢复网络后可重试同一次轮换。只有会话确实失效才跳转重新授权。
- 离线退出立即移除本机登录和缓存，保留仅能注销该次登录的独立凭据，联网或下次启动后重试注销。服务器确认前仍可能收到通用提示。移除社区成员会在服务器直接撤销全部设备。
- 续期设计参考 [RFC 9700 第 4.14 节](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) 中的轮换与闲置过期建议。这里的有效期是本项目采用的默认值。

## 三端打包

在本应用目录执行 `push/package.sh`。生成目录、设备标识、签名和项目配置都留在仓库外或忽略目录。Android 和 HarmonyOS 需要额外宿主，普通 `nsh package` 产物只包含对应平台的本地提醒。以下命令不需要真实服务端密钥。

### iOS

使用 NSH 0.11.0。原生扩展接收 NSH 应用委托回调与系统点击事件。独立应用需要开通 [APNs](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns)。签名 profile 的 aps-environment 为 development 时设置 `BIFANG_APNS_ENV=sandbox`，分发版使用 production。模拟器构建和启动验证不代表 APNs 送达。

```sh
push/package.sh ios-simulator
# 真机打包时通过正常签名流程补充 --profile 和 --sign 参数
```

### Android

使用 NSH 0.11.0、SDK 36、Gradle 9.7 和 JDK 17 或更高版本。可通过 `GRADLE` 指定可执行文件。脚本先生成 NSH 应用，再由 Gradle 使用同版本 Cargo 包中的 Java 宿主、原生库和资源构建包含 Firebase Messaging 的 APK。产物在 `push/android/build/outputs/apk/`。只在支持 Google 服务的 Android 设备上使用此通道。

```sh
push/package.sh android --abi arm64-v8a
```

未提供应用配置时可以编译和运行，Firebase 不会获取真实 token。接入 [Firebase Android 项目](https://firebase.google.com/docs/cloud-messaging/android/get-started) 时让 `FCM_RES` 指向外部资源根目录，目录内 `values/google_services.xml` 使用本应用的 google_app_id、google_api_key、gcm_defaultSenderId 和 project_id 字符串资源。使用与后端服务账号同一项目的客户端配置。正式签名由发行流程负责。后台通知由系统显示，点击经本应用私有 Activity 交给 NSH。

### HarmonyOS

鸿蒙扩展使用 NSH 0.10.0。将匹配的 CLI 和 DevEco 工具放到当前终端 PATH 前端。脚本为生成项目的 EntryAbility 安装 [Push Kit 注册](https://developer.huawei.com/consumer/cn/doc/harmonyOS-guides/push-get-token/) 和 [通知点击回调](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/push-send-alert/)，再执行 hvigor。使用最终重建的 HAP。重新生成项目后须重新安装适配。推送应用的 bundleName 与签名必须和项目一致。

```sh
export DEVECO_STUDIO_HOME=/Applications/DevEco-Studio.app
export OHOS_NDK_HOME="$DEVECO_STUDIO_HOME/Contents/sdk/default/openharmony"
export PATH="$OHOS_NDK_HOME/native/build-tools/cmake/bin:$PATH"
export CMAKE_TOOLCHAIN_FILE_aarch64_unknown_linux_ohos="$OHOS_NDK_HOME/native/build/cmake/ohos.toolchain.cmake"
push/package.sh harmonyos
```

## 验证范围

- 移动端运行 NSH 检查、领域测试和原生 `cargo test --locked community::`。覆盖账号校验、令牌不进入 JS、点击引用仅消费一次及注销。
- 社区仓库运行 `npm run test:push`。临时社区 HTTP 服务器和 SQLite 使用随机测试密钥，OpenIM 历史与三个厂商的网络传输使用隔离替身。
- 真实环境另行验证前台、锁屏、后台、进程退出后启动、点击、换号、权限撤销与令牌更新。使用测试账号和独立应用配置，核对同会话合并、账号隔离、无正文泄露和其他端连接不受影响。
