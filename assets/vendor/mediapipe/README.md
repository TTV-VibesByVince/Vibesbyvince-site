# MediaPipe (vendored)

Used by the Streamers Toolbox Thumbnails tab (`js/streamers-cutout.js`) to cut
a person out of a photo, on the visitor's own device.

- `vision_bundle.mjs`, `wasm/vision_wasm_internal.js`,
  `wasm/vision_wasm_internal.wasm`, `LICENSE`: from the npm package
  `@mediapipe/tasks-vision` 1.5.0 (Google, Apache License 2.0).
- `selfie_segmenter.tflite`: MediaPipe Selfie Segmenter (float16), from
  `https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`
  (Google, Apache License 2.0).

The files are unchanged. `.gitattributes` keeps git from changing their line
endings.

The bundle tries to send usage statistics (task type and timings, no
pictures) to `odml.pa.googleapis.com`. `streamers.html` has a
Content-Security-Policy `connect-src 'self'` that blocks this; when the
request fails the logger switches itself off.
