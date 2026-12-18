import ExpoModulesCore
import Foundation
import ImageIO
import CoreGraphics
import UniformTypeIdentifiers
import Vision

private enum PhotoError: Error { case invalidSource, encodingFailed }

// Only aggregate counts cross the native bridge. No pixel samples are retained.
private func frameMetrics(_ image: CGImage) -> [String: Int]? {
  let w = image.width
  let h = image.height
  guard w >= 3, h >= 3, w <= 1600, h <= 1600,
        let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8,
                                bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
                                bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
  context.setFillColor(gray: 1, alpha: 1)
  let rect = CGRect(x: 0, y: 0, width: CGFloat(w), height: CGFloat(h))
  context.fill(rect)
  context.draw(image, in: rect)
  guard let raw = context.data else { return nil }
  return withExtendedLifetime(context) {
    let pixels = raw.assumingMemoryBound(to: UInt8.self)
    var dark = 0, light = 0, edges = 0, count = 0
    for y in stride(from: 1, to: h - 1, by: 3) {
      for x in stride(from: 1, to: w - 1, by: 3) {
        let i = y * w + x
        let center = Int(pixels[i])
        if center <= 5 { dark += 1 }
        if center >= 250 { light += 1 }
        let horizontal = Int(pixels[i - 1]) + Int(pixels[i + 1])
        let vertical = Int(pixels[i - w]) + Int(pixels[i + w])
        if abs(4 * center - horizontal - vertical) >= 12 { edges += 1 }
        count += 1
      }
    }
    return ["count": count, "dark": dark, "light": light, "edges": edges]
  }
}

public final class OrzellPhotoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OrzellPhoto")
    // Dedicated stock barcode capture: use local pixels only. Do not return image data.
    AsyncFunction("scanProductBarcode") { (uri: String) -> String? in
      let fm = FileManager.default
      guard let url = URL(string: uri), url.isFileURL else { throw PhotoError.invalidSource }
      let input = url.resolvingSymlinksInPath().standardizedFileURL
      let cache = fm.urls(for: .cachesDirectory, in: .userDomainMask)[0].resolvingSymlinksInPath().standardizedFileURL
      guard input.path.hasPrefix(cache.path + "/") else { throw PhotoError.invalidSource }
      let info = try input.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
      guard info.isRegularFile == true, let bytes = info.fileSize, (1...41943040).contains(bytes),
            let source = CGImageSourceCreateWithURL(input as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? Int,
            let height = properties[kCGImagePropertyPixelHeight] as? Int,
            height > 0, width > 0, width <= 64000000 / height else {
        throw PhotoError.invalidSource
      }
      let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                     kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: 2400]
      guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
        throw PhotoError.encodingFailed
      }
      let request = VNDetectBarcodesRequest()
      request.symbologies = [.ean8, .ean13]
      try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
      guard let results = request.results, results.count == 1 else { return nil }
      return results.first?.payloadStringValue
    }.runOnQueue(DispatchQueue(label: "app.orzell.product.barcode", qos: .userInitiated))
    AsyncFunction("encode") { (uri: String, maxEdge: Int, quality: Double) -> [String: Any] in
      let fm = FileManager.default
      guard let url = URL(string: uri), url.isFileURL,
            (1...1600).contains(maxEdge), (0...1).contains(quality) else {
        throw PhotoError.invalidSource
      }
      let input = url.resolvingSymlinksInPath().standardizedFileURL
      let roots = [fm.urls(for: .documentDirectory, in: .userDomainMask)[0],
                   fm.urls(for: .cachesDirectory, in: .userDomainMask)[0], fm.temporaryDirectory]
      guard roots.contains(where: { input.path.hasPrefix($0.resolvingSymlinksInPath().standardizedFileURL.path + "/") }) else {
        throw PhotoError.invalidSource
      }
      let info = try input.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
      guard info.isRegularFile == true, let bytes = info.fileSize, (1...41943040).contains(bytes),
            let source = CGImageSourceCreateWithURL(input as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? Int,
            let height = properties[kCGImagePropertyPixelHeight] as? Int,
            height > 0, width > 0, width <= 64000000 / height else {
        throw PhotoError.invalidSource
      }
      let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                     kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: maxEdge]
      guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
        throw PhotoError.encodingFailed
      }
      let output = roots[1].appendingPathComponent(UUID().uuidString + ".jpg")
      guard let dest = CGImageDestinationCreateWithURL(output as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
        throw PhotoError.encodingFailed
      }
      // Add decoded pixels only. Source GPS, EXIF and comments must stay on device.
      CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
      guard CGImageDestinationFinalize(dest) else {
        try? fm.removeItem(at: output)
        throw PhotoError.encodingFailed
      }
      var result: [String: Any] = ["uri": output.absoluteString, "width": image.width, "height": image.height]
      if let metrics = frameMetrics(image) { result["frameMetrics"] = metrics }
      return result
    }.runOnQueue(DispatchQueue(label: "app.orzell.photo.encode", qos: .userInitiated))
  }
}
