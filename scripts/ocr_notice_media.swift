// Local OCR only. Keep text, confidence, and layout; do not infer table cells.
import Foundation
import Vision

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let indexURL = root.appendingPathComponent("data/raw/notice_media_index.json")
let entries = try JSONSerialization.jsonObject(with: Data(contentsOf: indexURL)) as! [[String: Any]]
var results = [[String: Any]]()
for entry in entries where entry["download_status"] as? String == "saved" {
    let source = entry["source_id"] as! String
    let url = root.appendingPathComponent(entry["path"] as! String)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ko-KR", "en-US"]
    request.usesLanguageCorrection = true
    do {
        try VNImageRequestHandler(url: url).perform([request])
        let lines: [[String: Any]] = (request.results ?? []).compactMap { observation in
            guard let candidate = observation.topCandidates(1).first else { return nil }
            return ["text": candidate.string, "confidence": candidate.confidence,
                    "x": observation.boundingBox.minX, "y": observation.boundingBox.minY,
                    "width": observation.boundingBox.width, "height": observation.boundingBox.height]
        }
        results.append(["source_id": source, "lines": lines,
                        "text": lines.compactMap { $0["text"] as? String }.joined(separator: "\n"),
                        "method": "Apple Vision accurate ko-KR/en-US", "verified": false])
        print("OCR \(source): \(lines.count) lines")
    } catch {
        results.append(["source_id": source, "error": String(describing: error), "verified": false])
        print("OCR \(source): \(error)")
    }
}
let output = root.appendingPathComponent("data/raw/notice_media_ocr.json")
try JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys]).write(to: output)
