# Project iVoice — AI Storytelling & Voice Generation Headless Plug-in Guide

เอกสารคู่มือสำหรับนำ **iVoice AI Storytelling + Thai Voice Generation Engine** ไปเสียบใช้งานกับเกมอื่นได้ทุก Engine (**Unity, Roblox, Web/HTML5/React, Godot, Discord/LINE Bot**) ผ่าน **Headless REST API (`/api/v1/*`)** โดยที่เกมหลักใช้ UI / ตัวละคร / ระบบฉากของตัวเอง 100%

- **Live Headless Simulator (ทดสอบทั้ง AI Storytelling + แผนที่สด + Voice Generation):** `https://ivoice-pi.vercel.app/sdk`
- **Base URL:** `https://ivoice-pi.vercel.app`
- **Auth Header (ถ้าตั้ง `IVOICE_ACCESS_CODE` ไว้):** `x-ivoice-code: 404TEST`
- **Plugin License Header (ถ้าตั้ง `IVOICE_PLUGIN_API_KEYS` ไว้):** `x-ivoice-api-key: <key>` หรือ `Authorization: Bearer <key>`
- **CORS:** เปิดรองรับ `GET, POST, OPTIONS` ข้ามโดเมนพร้อมใช้ (ปรับ allowlist ได้ด้วย env `IVOICE_CORS_ORIGINS`)

---

## 1. Endpoints Overview (`/api/v1/*`)

| Method & Path | หน้าที่ | Passcode / License |
| :--- | :--- | :---: |
| `GET /api/v1/stories` | ดึงรายชื่อตลับเรื่องทั้งหมด (`id`, `title`, `theme`, `goal`, `endings`, `companionMode`, `hasRealtimeMap`) | License ถ้าเปิดไว้ |
| `POST /api/v1/stories/generate` | สร้าง **Custom Story** (`customBlueprint`) ตามพรอมต์และธีมที่เกมหลักต้องการได้ทันที | ใช้ถ้าเปิดไว้ |
| `POST /api/v1/sessions/start` | เริ่มเซสชันใหม่ (ค่าเริ่มต้น `rubber-plantation` หรือส่ง `storyId` / `customBlueprint` + `hostContext`) | ใช้ถ้าเปิดไว้ |
| `POST /api/v1/sessions/turn` | ส่งคำสั่งผู้เล่น (รองรับ `playerNames` สูงสุด **12 คน**) → คืนค่า `{ state, turn, events[] }` (Stateless) | ใช้ถ้าเปิดไว้ |
| `POST /api/v1/sessions/recap` | สรุปเรื่องย่อ/ไฮไลต์หลังจบเกมสำหรับแชร์ลง Social หรือ UI ของเกมหลัก | ใช้ถ้าเปิดไว้ |
| `POST /api/v1/tts` | แปลงบทพูดเป็นไฟล์เสียงพากย์ไทย (`audioBase64`, `mimeType`, `provider`) | ใช้ถ้าเปิดไว้ |

### โครงสร้าง `events[]` ที่เกมหลักเอาไปผูก Logic ต่อได้ทันที

ทุกครั้งที่เรียก `/api/v1/sessions/turn` ระบบจะสกัดอีเวนต์มาตรฐานให้เกมหลักนำไปสั่งเปิดประตู ขยับแผนที่ แจกไอเทม หรือปลดล็อกเควสต์ได้ทันที:

- `{ "type": "SESSION_STARTED", "storyId": "...", "title": "..." }`
- `{ "type": "CLUE_FOUND", "clue": "..." }`
- `{ "type": "ITEM_ADDED", "item": "..." }` / `{ "type": "ITEM_REMOVED", "item": "..." }`
- `{ "type": "TRUST_CHANGED", "speaker": "mint" | "knight", "name": "...", "delta": 10, "value": 60 }`
- `{ "type": "WORLD_CHANGED", "field": "lightsOn" | "doorState", "value": false }`
- `{ "type": "LOCATION_CHANGED", "location": "...", "locationLabel": "...", "nodeId": "..." }`
- `{ "type": "MAP_NODE_DISCOVERED", "nodeId": "...", "label": "...", "kind": "outdoor" | "room" | "danger" | "landmark" }`
- `{ "type": "FRAME_CHANGED", "frame": "storyline" | "diverged" }`
- `{ "type": "CRISIS_TRIGGERED", "seconds": 15, "prompt": "..." }`
- `{ "type": "ENDED", "endingId": "...", "endingTitle": "...", "endingTier": "true" | "secret" | "survival" | "dark" | "bad", "cluesCount": 3, "peakTension": 82 }`

---

## 2. ตัวอย่างโค้ดเสียบเข้าเกมแต่ละ Engine

### Unity (C# — `UnityWebRequest`)
```csharp
using System.Collections;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

public class IVoiceBridge : MonoBehaviour {
    private const string BaseUrl = "https://ivoice-pi.vercel.app";
    private const string Passcode = "404TEST";

    public IEnumerator StartStoryAndSpeak(string storyId = "rubber-plantation", string playerName = "Alex") {
        // 1. Start AI Storytelling session (includes Realtime sceneMap & events[])
        string body = $"{{\"storyId\":\"{storyId}\",\"hostContext\":{{\"playerName\":\"{playerName}\",\"items\":[\"คีย์การ์ดลับ\"]}}}}";
        using var req = new UnityWebRequest($"{BaseUrl}/api/v1/sessions/start", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("Content-Type", "application/json");
        req.SetRequestHeader("x-ivoice-code", Passcode);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success) {
            Debug.Log("iVoice Started: " + req.downloadHandler.text);
        }

        // 2. Generate Thai voice audio via /api/v1/tts
        string ttsBody = $"{{\"storyId\":\"{storyId}\",\"speaker\":\"mint\",\"mood\":\"tense\",\"text\":\"ข้างหน้ามีรอยลากเข้าไปในบ้าน!\"}}";
        using var tts = new UnityWebRequest($"{BaseUrl}/api/v1/tts", "POST");
        tts.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(ttsBody));
        tts.downloadHandler = new DownloadHandlerBuffer();
        tts.SetRequestHeader("Content-Type", "application/json");
        tts.SetRequestHeader("x-ivoice-code", Passcode);
        yield return tts.SendWebRequest();
        if (tts.result == UnityWebRequest.Result.Success) {
            Debug.Log("iVoice TTS: " + tts.downloadHandler.text); // { audioBase64, mimeType, provider }
        }
    }
}
```

### Roblox (Luau — `HttpService` บน Server Script)
```lua
local HttpService = game:GetService("HttpService")
local BASE_URL = "https://ivoice-pi.vercel.app"
local HEADERS = {
    ["Content-Type"] = "application/json",
    ["x-ivoice-code"] = "404TEST",
}

local function startIVoice(storyId, playerName)
    local res = HttpService:RequestAsync({
        Url = BASE_URL .. "/api/v1/sessions/start",
        Method = "POST",
        Headers = HEADERS,
        Body = HttpService:JSONEncode({
            storyId = storyId or "rubber-plantation",
            hostContext = { playerName = playerName, items = { "คีย์การ์ดลับ" } },
        }),
    })
    return HttpService:JSONDecode(res.Body)
end

local function generateVoice(storyId, speaker, mood, text)
    local res = HttpService:RequestAsync({
        Url = BASE_URL .. "/api/v1/tts",
        Method = "POST",
        Headers = HEADERS,
        Body = HttpService:JSONEncode({
            storyId = storyId or "rubber-plantation",
            speaker = speaker or "mint",
            mood = mood or "tense",
            text = text,
        }),
    })
    return HttpService:JSONDecode(res.Body) -- { audioBase64, mimeType, provider }
end
```

### Web Game / Phaser / Three.js / Discord & LINE Bot (JavaScript)
```js
const headers = {
  "Content-Type": "application/json",
  "x-ivoice-code": "404TEST",
};

// 1. Start session (flagship rubber-plantation with Paimon companion + realtime sceneMap)
const { state } = await fetch("https://ivoice-pi.vercel.app/api/v1/sessions/start", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "rubber-plantation",
    hostContext: { playerName: "Alex", items: ["คีย์การ์ดลับ"] },
  }),
}).then((r) => r.json());

// 2. Send player action (supports playerNames up to 12 players)
const next = await fetch("https://ivoice-pi.vercel.app/api/v1/sessions/turn", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "rubber-plantation",
    state,
    playerNames: ["Alex", "Mint"],
    playerInput: "อ้อมไปดูหลังบ้านแทน",
  }),
}).then((r) => r.json());

for (const ev of next.events) {
  if (ev.type === "LOCATION_CHANGED") console.log("Move player to:", ev.nodeId ?? ev.location);
  if (ev.type === "MAP_NODE_DISCOVERED") console.log("Reveal new map node:", ev.label);
  if (ev.type === "FRAME_CHANGED") console.log("Narrative frame:", ev.frame);
  if (ev.type === "CRISIS_TRIGGERED") console.log("Start timer:", ev.seconds, ev.prompt);
  if (ev.type === "CLUE_FOUND") console.log("Unlock door in host game:", ev.clue);
  if (ev.type === "ENDED") console.log("Give reward:", ev.endingId, ev.endingTier);
}

// 3. Generate Thai voice audio from the AI response
const voice = await fetch("https://ivoice-pi.vercel.app/api/v1/tts", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "rubber-plantation",
    speaker: next.turn.segments[0]?.speaker ?? "narrator",
    mood: next.turn.segments[0]?.mood ?? "tense",
    text: next.turn.segments[0]?.text ?? "",
  }),
}).then((r) => r.json());
console.log("Audio provider:", voice.provider, voice.mimeType);
```

---

## 3. Story Cartridge Format (`.ivoice.json` — สำหรับ Hero Quest 2)

ในหน้า **Episodes** ผู้ใช้สามารถกด **ส่งออกตลับ (.json)** หรือ **นำเข้าตลับ (.json)** ได้ทันที:
- โครงสร้างไฟล์เป็น `{ "format": "ivoice-cartridge", "version": 1, "blueprint": { ...StoryBlueprint } }`
- สามารถส่ง `blueprint` ก้อนเดียวกันนี้เข้าฟิลด์ `customBlueprint` ของ `POST /api/v1/sessions/start` และ `POST /api/v1/sessions/turn` เพื่อให้เกมอื่นเล่นเนื้อเรื่องที่สร้างเองได้โดยไม่ต้องแก้โค้ดฝั่งเซิร์ฟเวอร์
- หรือให้เกมภายนอกสร้างตลับใหม่สดๆ ผ่าน `POST /api/v1/stories/generate`:

```js
const gen = await fetch("https://ivoice-pi.vercel.app/api/v1/stories/generate", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-ivoice-code": "404TEST",
  },
  body: JSON.stringify({
    prompt: "เกม RPG อวกาศ หลุดเข้ามาในยานร้างที่ AI ควบคุมกำลังโกหกเรื่องออกซิเจน",
    theme: "sci-fi-cyberpunk",
    durationMinutes: 10,
  }),
}).then((r) => r.json());

// นำ gen.blueprint ไปส่งเป็น customBlueprint ใน /sessions/start และ /sessions/turn ได้ทันที
```
