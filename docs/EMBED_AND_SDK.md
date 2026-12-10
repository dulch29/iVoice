# Project iVoice — Headless Plug-in Engine & SDK Guide

เอกสารคู่มือสำหรับนำ **iVoice Story & Voice Engine** ไปเสียบใช้งานกับเกมอื่นได้ทุก Engine (**Unity, Roblox, Web/HTML5/React, Godot, Discord/LINE Bot**) ผ่าน **Headless REST API (`/api/v1/*`)** โดยที่เกมหลักใช้ UI / ตัวละคร / ระบบฉากของตัวเอง 100%

- **Live Headless Simulator (ทดสอบเรียก API จริงแบบไม่มี iframe):** `https://ivoice-pi.vercel.app/sdk`
- **Base URL:** `https://ivoice-pi.vercel.app`
- **Auth Header (ถ้าตั้ง `IVOICE_ACCESS_CODE` ไว้):** `x-ivoice-code: 404TEST`
- **CORS:** เปิดรองรับ `GET, POST, OPTIONS` ข้ามโดเมนพร้อมใช้ (ปรับ allowlist ได้ด้วย env `IVOICE_CORS_ORIGINS`)

---

## 1. Endpoints Overview (`/api/v1/*`)

| Method & Path | หน้าที่ | Passcode |
| :--- | :--- | :---: |
| `GET /api/v1/stories` | ดึงรายชื่อตลับเรื่องทั้งหมด (`id`, `title`, `theme`, `goal`, `endings`) | ไม่ต้องใช้ |
| `POST /api/v1/sessions/start` | เริ่มเซสชันใหม่ (รับ `storyId` หรือ `customBlueprint` ตลับของเกมคุณ + `hostContext`) | ใช้ถ้าเปิดไว้ |
| `POST /api/v1/sessions/turn` | ส่งคำสั่งผู้เล่น → คืนค่า `{ state, turn, events[] }` (Stateless) | ใช้ถ้าเปิดไว้ |
| `POST /api/v1/tts` | แปลงบทพูดเป็นไฟล์เสียงพากย์ไทย (`audioBase64` + `mimeType`) | ใช้ถ้าเปิดไว้ |

### โครงสร้าง `events[]` ที่เกมหลักเอาไปผูก Logic ต่อได้ทันที

ทุกครั้งที่เรียก `/api/v1/sessions/turn` ระบบจะสกัดอีเวนต์มาตรฐานให้เกมหลักนำไปสั่งเปิดประตู แจกไอเทม หรือปลดล็อกเควสต์ได้ทันที:

- `{ "type": "CLUE_FOUND", "clue": "..." }`
- `{ "type": "ITEM_ADDED", "item": "..." }` / `{ "type": "ITEM_REMOVED", "item": "..." }`
- `{ "type": "TRUST_CHANGED", "speaker": "mint" | "knight", "name": "...", "delta": 10, "value": 60 }`
- `{ "type": "WORLD_CHANGED", "field": "lightsOn" | "doorState", "value": false }`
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

    public IEnumerator StartStory(string storyId, string playerName) {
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
    }
}
```

### Roblox (Luau — `HttpService` บน Server Script)
```lua
local HttpService = game:GetService("HttpService")
local BASE_URL = "https://ivoice-pi.vercel.app"

local function startIVoice(storyId, playerName)
    local res = HttpService:RequestAsync({
        Url = BASE_URL .. "/api/v1/sessions/start",
        Method = "POST",
        Headers = {
            ["Content-Type"] = "application/json",
            ["x-ivoice-code"] = "404TEST",
        },
        Body = HttpService:JSONEncode({
            storyId = storyId,
            hostContext = { playerName = playerName, items = { "คีย์การ์ดลับ" } },
        }),
    })
    return HttpService:JSONDecode(res.Body)
end
```

### Web Game / Phaser / Three.js / Discord & LINE Bot (JavaScript)
```js
const headers = {
  "Content-Type": "application/json",
  "x-ivoice-code": "404TEST",
};

const { state, turn } = await fetch("https://ivoice-pi.vercel.app/api/v1/sessions/start", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "vault-b2",
    hostContext: { playerName: "Alex", items: ["คีย์การ์ดลับ"] },
  }),
}).then((r) => r.json());

const next = await fetch("https://ivoice-pi.vercel.app/api/v1/sessions/turn", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "vault-b2",
    state,
    playerInput: "กดวิทยุจี้ถามพี่คิงเรื่องประตู",
  }),
}).then((r) => r.json());

for (const ev of next.events) {
  if (ev.type === "CLUE_FOUND") console.log("Unlock door in host game:", ev.clue);
  if (ev.type === "ENDED") console.log("Give reward:", ev.endingId, ev.endingTier);
}
```

---

## 3. Story Cartridge Format (`.ivoice.json` — สำหรับ Hero Quest 2)

ในหน้า **Episodes** ผู้ใช้สามารถกด **ส่งออกตลับ (.json)** หรือ **นำเข้าตลับ (.json)** ได้ทันที:
- โครงสร้างไฟล์เป็น `{ "format": "ivoice-cartridge", "version": 1, "blueprint": { ...StoryBlueprint } }`
- สามารถส่ง `blueprint` ก้อนเดียวกันนี้เข้าฟิลด์ `customBlueprint` ของ `POST /api/v1/sessions/start` และ `POST /api/v1/sessions/turn` เพื่อให้เกมอื่นเล่นเนื้อเรื่องที่สร้างเองได้โดยไม่ต้องแก้โค้ดฝั่งเซิร์ฟเวอร์
