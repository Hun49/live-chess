# Optional Custom Coach Voice Clips (e.g. ElevenLabs)

Live Chess ships with dynamic, offline **Kokoro-82M** TTS (`kokoro-js`, Apache 2.0) enabled via **Settings → Voice Coach**.

If you want a handful of ultra-polished signature reaction clips (recorded externally in ElevenLabs or another tool), place them in this folder and add a `manifest.json` file here:

```json
{
  "brilliant": "/voice/brilliant.mp3",
  "pass": "/voice/mastered.mp3",
  "mistake": "/voice/mistake.mp3"
}
```

When `manifest.json` exists, those clips play instantaneously for matching reactions while Kokoro-82M continues to speak all dynamic opening explanations, drill feedback, and move coaching lines.
