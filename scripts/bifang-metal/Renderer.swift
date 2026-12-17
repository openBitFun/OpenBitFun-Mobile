import MetalKit
import simd

private struct Draw: Decodable {
  let start, count, mode, texture: Int
  let alpha, shadow: Bool
}
private struct Scene: Decodable {
  let draws: [Draw]
  let textures: Int
  let shadow: [Float]
}
private struct Frame {
  var camera, light, body: simd_float4x4
  var eye, gesture: SIMD4<Float>
}

private typealias V = SIMD3<Float>
private typealias M = simd_float4x4
private func rotation(_ angle: Float, _ axis: V) -> M {
  M(simd_quatf(angle: angle, axis: axis))
}
private func translation(_ v: V) -> M {
  var m = matrix_identity_float4x4
  m.columns.3 = SIMD4(v, 1)
  return m
}

private func viewProjection(eye: V, at: V, aspect: Float, close: Bool) -> M {
  let back = normalize(eye - at)
  let right = normalize(cross(V(0, 1, 0), back))
  let up = cross(back, right)
  let world = M(SIMD4(right, 0), SIMD4(up, 0), SIMD4(back, 0), SIMD4(eye, 1))
  let y: Float = 1 / tan((close ? 34 : 42) * Float.pi / 360)
  let near: Float = 0.5
  let far: Float = 110
  let projection = M(
    SIMD4(y / aspect, 0, 0, 0), SIMD4(0, y, 0, 0),
    SIMD4(0, close ? 0 : -0.08, -(far + near) / (far - near), -1),
    SIMD4(0, 0, -2 * far * near / (far - near), 0))
  return projection * world.inverse
}

final class Renderer: NSObject, MTKViewDelegate {
  private let queue: MTLCommandQueue
  private let solid, strands, alpha, depth: MTLRenderPipelineState
  private let writeDepth, readDepth: MTLDepthStencilState
  private let shadow: MTLTexture
  private let geometry, groom: MTLBuffer
  private let textures: [MTLTexture]
  private let scene: Scene
  private let light: M
  private var time: Float = 0
  private var elapsed: Float = 2
  private var previous = CACurrentMediaTime()
  private(set) var count = 0
  var close = false
  var night = false
  func pet() { elapsed = 0 }

  init(_ view: MTKView, root: URL) throws {
    let device = view.device!
    queue = device.makeCommandQueue()!
    let description = try JSONDecoder().decode(
      Scene.self, from: Data(contentsOf: root.appendingPathComponent("scene.json")))
    scene = description
    light = description.shadow.withUnsafeBytes { $0.loadUnaligned(as: M.self) }
    func buffer(_ file: String) throws -> MTLBuffer {
      let data = try Data(contentsOf: root.appendingPathComponent(file))
      return data.withUnsafeBytes {
        device.makeBuffer(bytes: $0.baseAddress!, length: $0.count, options: .storageModeShared)!
      }
    }
    geometry = try buffer("scene.bin")
    groom = try buffer("groom.bin")
    let loader = MTKTextureLoader(device: device)
    textures = try (0...description.textures).map { i in
      let name = i == description.textures ? "moon.png" : "\(i).png"
      return try loader.newTexture(
        URL: root.appendingPathComponent(name), options: [.SRGB: true, .generateMipmaps: true])
    }
    let msl = try String(contentsOf: root.appendingPathComponent("Cabin.metal"), encoding: .utf8)
    let library = try device.makeLibrary(source: msl, options: nil)
    func pipeline(_ name: String, blend: Bool = false) throws -> MTLRenderPipelineState {
      let desc = MTLRenderPipelineDescriptor()
      desc.vertexFunction = library.makeFunction(name: name)
      desc.depthAttachmentPixelFormat = .depth32Float
      if name != "depthOnly" {
        desc.fragmentFunction = library.makeFunction(name: "shade")
        desc.rasterSampleCount = view.sampleCount
        let color = desc.colorAttachments[0]!
        color.pixelFormat = view.colorPixelFormat
        color.isBlendingEnabled = blend
        color.sourceRGBBlendFactor = .sourceAlpha
        color.destinationRGBBlendFactor = .oneMinusSourceAlpha
        color.destinationAlphaBlendFactor = .oneMinusSourceAlpha
      }
      return try device.makeRenderPipelineState(descriptor: desc)
    }
    solid = try pipeline("solid")
    strands = try pipeline("strand")
    alpha = try pipeline("solid", blend: true)
    depth = try pipeline("depthOnly")
    let desc = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: .depth32Float, width: 1024, height: 1024, mipmapped: false)
    desc.storageMode = .private
    desc.usage = [.renderTarget, .shaderRead]
    shadow = device.makeTexture(descriptor: desc)!
    let z = MTLDepthStencilDescriptor()
    z.depthCompareFunction = .lessEqual
    z.isDepthWriteEnabled = true
    writeDepth = device.makeDepthStencilState(descriptor: z)!
    z.isDepthWriteEnabled = false
    readDepth = device.makeDepthStencilState(descriptor: z)!
    super.init()
  }

  private func frame(aspect: Float) -> Frame {
    let now = CACurrentMediaTime()
    let dt = Float(min(now - previous, 0.05))
    previous = now
    time += dt
    elapsed += dt
    let t = elapsed
    func ramp(_ a: Float, _ b: Float) -> Float {
      let u = min(1, max(0, (t - a) / (b - a)))
      return u * u * (3 - 2 * u)
    }
    func arc(_ start: Float, _ end: Float) -> Float {
      let u = (t - start) / (end - start)
      return max(0, 4 * u * (1 - u))
    }
    let squash = ramp(0, 0.12) - ramp(0.12, 0.22) + 0.85 * (ramp(0.59, 0.70) - ramp(0.70, 0.82))
    let jump = arc(0.15, 0.66) + 0.21 * arc(0.74, 0.97)
    let smile = ramp(0.10, 0.24) - ramp(0.87, 1.18)
    let blink = max(0, 1 - abs(time.truncatingRemainder(dividingBy: 3.6) - 2.5) * 11)
    let stretch =
      0.023 * sin(time * 2.48) + 0.11 * (ramp(0.15, 0.24) - ramp(0.24, 0.44)) - 0.15 * squash
    let size: Float = 1.78
    let h = size * 0.396
    let pos = V(1.56, h + 0.034 * sin(time * 2.35) + jump * 0.41 - squash * 0.083, -0.66)
    let at = close ? V(pos.x, h + 0.34, pos.z) : V(0, 0.78, 0)
    let dist = close ? max(4.65, 2.68 / aspect) : max(15.2, 9.6 / aspect) * 1.01
    let direction =
      close ? V(0.15, 0.23, 1) : V(cos(0.49) / sqrt(2), sin(0.49), cos(0.49) / sqrt(2))
    let eye = at + direction * dist
    let glance = sin(time * 1.25) * 0.13 + sin(time * 0.53) * 0.11
    let yaw =
      close
      ? 0.37 + glance * 0.42 : atan2(eye.x - pos.x, eye.z - pos.z) + (t < 1.18 ? 0 : glance - 0.16)
    let pitch: Float = (close ? -0.08 : -0.31) + sin(time * 2) * 0.042 + squash * 0.18
    let roll = 0.045 * sin(time * 1.8) - 0.18 * jump
    let scale = M(
      diagonal: SIMD4(
        size * (1 - stretch * 0.48), size * (1 + stretch), size * (1 - stretch * 0.48), 1))
    let body =
      translation(pos) * rotation(yaw, V(0, 1, 0)) * rotation(pitch, V(1, 0, 0))
      * rotation(roll, V(0, 0, 1)) * scale
    let wobble = sin(time * 2.4) * 0.042 + sin(t * 17) * exp(-t * 3) * 0.37
    return Frame(
      camera: viewProjection(eye: eye, at: at, aspect: aspect, close: close), light: light,
      body: body,
      eye: SIMD4(eye, night ? 1 : 0), gesture: SIMD4(blink, smile, wobble, close ? 0.00265 : 0.0058)
    )
  }

  func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
  func draw(in view: MTKView) {
    guard let command = queue.makeCommandBuffer(), let pass = view.currentRenderPassDescriptor,
      let drawable = view.currentDrawable
    else { return }
    var f = frame(aspect: Float(view.drawableSize.width / view.drawableSize.height))
    pass.colorAttachments[0].clearColor =
      night ? MTLClearColorMake(0.002, 0.005, 0.014, 1) : MTLClearColorMake(0.74, 0.72, 0.65, 1)
    let map = MTLRenderPassDescriptor()
    map.depthAttachment.texture = shadow
    map.depthAttachment.loadAction = .clear
    map.depthAttachment.storeAction = .store
    map.depthAttachment.clearDepth = 1
    let bytes = MemoryLayout<Frame>.stride
    func begin(_ output: MTLRenderPassDescriptor, _ pipeline: MTLRenderPipelineState)
      -> MTLRenderCommandEncoder
    {
      let e = command.makeRenderCommandEncoder(descriptor: output)!
      e.setRenderPipelineState(pipeline)
      e.setDepthStencilState(writeDepth)
      e.setVertexBuffer(geometry, offset: 0, index: 0)
      e.setVertexBytes(&f, length: bytes, index: 1)
      return e
    }
    let shadows = begin(map, depth)
    for item in scene.draws where item.shadow {
      var kind = Int32(item.mode)
      shadows.setVertexBytes(&kind, length: 4, index: 2)
      shadows.drawPrimitives(type: .triangle, vertexStart: item.start, vertexCount: item.count)
    }
    shadows.endEncoding()
    let main = begin(pass, solid)
    main.setFragmentTexture(shadow, index: 1)
    main.setFragmentBytes(&f, length: bytes, index: 1)
    func meshes(_ transparent: Bool) {
      main.setVertexBuffer(geometry, offset: 0, index: 0)
      for item in scene.draws where item.alpha == transparent {
        var mode = SIMD2<Int32>(Int32(item.mode), item.texture < 0 ? 0 : 1)
        let index = night && item.mode == 2 ? textures.count - 1 : max(0, item.texture)
        main.setFragmentTexture(textures[index], index: 0)
        main.setVertexBytes(&mode, length: 4, index: 2)
        main.setFragmentBytes(&mode, length: 8, index: 2)
        main.drawPrimitives(type: .triangle, vertexStart: item.start, vertexCount: item.count)
      }
    }
    meshes(false)
    main.setRenderPipelineState(strands)
    main.setVertexBuffer(groom, offset: 0, index: 0)
    var fur = SIMD2<Int32>(9, 0)
    main.setFragmentBytes(&fur, length: 8, index: 2)
    main.drawPrimitives(
      type: .triangleStrip, vertexStart: 0, vertexCount: 7, instanceCount: close ? 32000 : 9400)
    main.setRenderPipelineState(alpha)
    main.setDepthStencilState(readDepth)
    meshes(true)
    main.endEncoding()
    command.present(drawable)
    command.commit()
    count += 1
  }
}
