import MetalKit
import UIKit
import WebKit

@main
final class App: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    let window = UIWindow(frame: UIScreen.main.bounds)
    window.rootViewController = Comparison()
    window.makeKeyAndVisible()
    self.window = window
    return true
  }
}

final class Comparison: UIViewController, WKNavigationDelegate {
  private let root = Bundle.main.resourceURL!
  private let metal = MTKView()
  private var web: WKWebView?
  private var renderer: Renderer?
  private let engine = UISegmentedControl(items: ["原生 Metal", "Three.js"])
  private let lens = UISegmentedControl(items: ["小屋全景", "毕方特写"])
  private let sky = UISegmentedControl(items: ["午后", "夜晚"])
  private let message = UILabel()
  private var webReady = false
  private let controls = UIStackView()
  private var native: Bool { engine.selectedSegmentIndex == 0 }
  private var dark: Bool { sky.selectedSegmentIndex == 1 }
  private var close: Bool { lens.selectedSegmentIndex == 1 }
  override var preferredStatusBarStyle: UIStatusBarStyle { dark ? .lightContent : .darkContent }
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(red: 0.88, green: 0.86, blue: 0.81, alpha: 1)
    metal.device = MTLCreateSystemDefaultDevice()
    metal.colorPixelFormat = .bgra8Unorm_srgb
    metal.depthStencilPixelFormat = .depth32Float
    metal.sampleCount = metal.device?.supportsTextureSampleCount(4) == true ? 4 : 1
    metal.contentScaleFactor = 2
    metal.autoResizeDrawable = false
    metal.preferredFramesPerSecond = ProcessInfo.processInfo.arguments.contains("-eco") ? 30 : 60
    metal.isPaused = true
    view.addSubview(metal)
    let args = ProcessInfo.processInfo.arguments
    engine.selectedSegmentIndex = args.contains("-web") ? 1 : 0
    lens.selectedSegmentIndex = args.contains("-near") ? 1 : 0
    sky.selectedSegmentIndex = args.contains("-night") ? 1 : 0
    let title = UILabel()
    title.text = "毕方小屋"
    title.font = .systemFont(ofSize: 22, weight: .bold)
    title.textColor = .label
    let head = UIStackView(arrangedSubviews: [title, engine])
    head.alignment = .center
    engine.widthAnchor.constraint(equalToConstant: 211).isActive = true
    let pair = UIStackView(arrangedSubviews: [lens, sky])
    pair.spacing = 10
    pair.distribution = .fillEqually
    for toggle in [engine, lens, sky] {
      toggle.addTarget(self, action: #selector(refresh), for: .valueChanged)
    }
    var style = UIButton.Configuration.filled()
    style.title = "摸摸毕方"
    style.image = UIImage(systemName: "hand.tap.fill")
    style.imagePadding = 7
    style.cornerStyle = .capsule
    style.baseBackgroundColor = UIColor(red: 0.10, green: 0.36, blue: 0.34, alpha: 1)
    style.baseForegroundColor = .white
    let pet = UIButton(configuration: style)
    pet.addTarget(self, action: #selector(tap), for: .touchUpInside)
    controls.axis = .vertical
    controls.spacing = 15
    controls.addArrangedSubview(pair)
    controls.addArrangedSubview(pet)
    message.numberOfLines = 0
    message.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
    for item in [head, controls, message] as [UIView] {
      item.translatesAutoresizingMaskIntoConstraints = false
      view.addSubview(item)
    }
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      head.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12),
      head.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 22),
      head.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -22),
      controls.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -16),
      controls.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 22),
      controls.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -22),
      pet.heightAnchor.constraint(equalToConstant: 48),
      message.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      message.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
      message.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
    ])
    metal.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tap)))
    refresh()
    if args.contains("-bench") { startMeter() }
  }

  // Sample submission rate only in the benchmark. Never count display
  // callbacks as completed GPU frames.
  private func startMeter() {
    Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] timer in
      guard let self else {
        timer.invalidate()
        return
      }
      if self.native {
        self.report(self.renderer?.count ?? 0)
      } else if self.webReady {
        self.web?.evaluateJavaScript("window.labCount || 0") { n, _ in self.report(n as? Int ?? 0) }
      }
    }
  }
  private func report(_ number: Int) {
    let path = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("frames.txt")
    let row = "\(ProcessInfo.processInfo.processIdentifier) \(CACurrentMediaTime()) \(number)"
    try? row.write(to: path, atomically: true, encoding: .utf8)
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    metal.frame = view.bounds
    let size = CGSize(width: view.bounds.width * 2, height: view.bounds.height * 2)
    if metal.drawableSize != size { metal.drawableSize = size }
    web?.frame = view.bounds
  }

  @objc private func tap() {
    if native {
      renderer?.pet()
    } else {
      web?.evaluateJavaScript("window.__worldDebug.dispatch({type:'trigger_pet'})")
    }
  }

  @objc private func refresh() {
    message.text = nil
    overrideUserInterfaceStyle = dark ? .dark : .light
    setNeedsStatusBarAppearanceUpdate()
    metal.isHidden = !native
    metal.isPaused = !native
    if native && renderer == nil {
      do {
        guard metal.device != nil else {
          message.text = "此模拟器没有 Metal 设备"
          return
        }
        renderer = try Renderer(metal, root: root)
        metal.delegate = renderer
      } catch {
        message.text = error.localizedDescription
        NSLog("Metal: %@", error.localizedDescription)
      }
    }
    renderer?.close = close
    renderer?.night = dark
    if !native && web == nil {
      let web = WKWebView(frame: view.bounds)
      web.isOpaque = false
      web.backgroundColor = .clear
      message.text = "正在载入 Three.js…"
      web.scrollView.contentInsetAdjustmentBehavior = .never
      web.scrollView.isScrollEnabled = false
      web.navigationDelegate = self
      view.insertSubview(web, aboveSubview: metal)
      self.web = web
      web.loadFileURL(root.appendingPathComponent("web.html"), allowingReadAccessTo: root)
    }
    web?.isHidden = native
    if webReady { syncWeb() }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    message.text = nil
    webReady = true
    syncWeb()
  }
  private func syncWeb() {
    let js = """
      (() => {
        window.halfRate=\(ProcessInfo.processInfo.arguments.contains("-eco"));
        const d=window.__worldDebug;
        d.dispatch({type:'set_paused',paused:\(native)});
        if (\(native)) return;
        const snapshot=d.getSnapshot();
        snapshot.environment.timeOfDay='\(dark ? "night":"afternoon")';
        d.dispatch({type:'sync_snapshot',snapshot});
        d.dispatch({type:'set_stage_framing',visibleRatio:0.84});
        d.setCloseup(\(close));
      })()
      """
    web?.evaluateJavaScript(js) { [weak self] _, error in
      if let error { self?.message.text = error.localizedDescription }
    }
  }
}
