import AppKit
import Foundation
import Vision

let arguments = CommandLine.arguments
if arguments.count < 2 {
    fputs("usage: ocr-lines image\n", stderr)
    exit(2)
}

guard let image = NSImage(contentsOfFile: arguments[1]),
      let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let cgImage = bitmap.cgImage
else {
    exit(1)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .fast
request.usesLanguageCorrection = false
request.recognitionLanguages = ["en-US", "pl-PL"]

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
try handler.perform([request])
for observation in request.results ?? [] {
    if let text = observation.topCandidates(1).first?.string {
        print(text)
    }
}
