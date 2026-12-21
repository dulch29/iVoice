# Graph Report - iVoice  (2026-12-16)

## Corpus Check
- 166 files · ~161,191 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 3, .example 1, .ipynb 1)

## Summary
- 1527 nodes · 3871 edges · 85 communities (80 shown, 5 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 131 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `3edb0a55`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- rate-limit.ts
- scene-map.ts
- room-store.ts
- Audio Engine & TTS Types
- AI Story Director Core
- Soundscape Audio Unit Tests
- สตอรี่บอร์ด: หมอผีล่าค่าหัว คืนลอยกระทงผีดุ
- Rubber Plantation Map Rules
- GameStage.tsx
- Custom Episode Generator & Schema
- Hands-Free Driving Mode (Auto-Listen + Wake Lock)
- tts.ts
- Local GPU TTS FastAPI Server
- stages.test.tsx
- package.json
- API Key Pool & Retry
- Start Screen & Local Progress
- eval-director.mjs
- TypeScript Compiler Config
- Opening Voice Batch Generator
- ElevenLabs TTS Acting & Streaming
- Anti-Slop UI Design Rules
- Runtime Package Dependencies
- recap-generator.ts
- MultiplayerLobby.tsx
- test-ink.mjs
- Latex Shed Scene Backdrop
- Project Rules & Agent Setup
- Rules.md
- NPM Build & Test Scripts
- Apartment 904 Scene Backdrop
- Vault B2 Scene Backdrop
- Floor 2 Bedroom Scene Art
- tts.test.ts
- Paimon & Realtime Map Specs
- TypewriterSubtitle.tsx
- House Back Exterior Scene Art
- House Front Exterior Scene Art
- Highway 2AM Scene Backdrop
- Canal Boat Scene Art
- Floor 1 Shrine Scene Art
- Riverbank Clear Scene Art
- elevenlabs-keys.ts
- CaseTapeSummary.tsx
- Planning & Task Breakdown Skill
- Menu School Horror Backdrop
- Capsized Canal Boat Scene Art
- Floor 2 Widow Scene Art
- Root Layout & Typography
- ElevenLabs Sound Effects Skill
- ElevenLabs CLI & SDK Setup
- eslint.config.mjs
- Muddy Riverbank Scene Art
- coverage.spec.ts
- ink-engine.ts
- health/route.ts
- useVoiceInput.ts
- thai-tts-normalize.ts
- Spec & Plan: Voice Immersion Pack (Inspired by *3AM Stories*)
- vitest
- opengraph-image.tsx
- routes.test.ts
- sessions/turn/route.ts
- v1/tts/route.ts
- StartScreen.tsx
- guardApiRequest
- PITCH_SCRIPT_90S.md
- registry.ts
- rubber-plantation.test.ts
- stories/types.ts
- Local F5-TTS-Thai / ThonburianTTS Server
- options.ts
- Architecture & Core Modules
- Project iVoice
- Rules — Single-PM + Sub-Agent Hybrid
- StoryBlueprint Cartridge Schema
- WaveformVisualizer.tsx
- Sub-Agent: `developer`
- Sub-Agent: `researcher`
- Project Status
- state.ts
- NarrationSegment

## God Nodes (most connected - your core abstractions)
1. `HorrorAudioEngine` - 77 edges
2. `generateNextTurn()` - 50 edges
3. `GameStage()` - 43 edges
4. `MultiplayerStage()` - 33 edges
5. `Button` - 33 edges
6. `guardApiRequest()` - 31 edges
7. `vitest` - 31 edges
8. `getEnvLimit()` - 30 edges
9. `StoryBlueprint` - 29 edges
10. `readJsonBodyWithLimit()` - 29 edges

## Surprising Connections (you probably didn't know these)
- `2. AI Game Master & Narrative Engine` --references--> `generateNextTurn()`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/ai/director.ts
- `5) Streaming Segment-0 Pipeline ลด Time-to-First-Audio (Impact: สูง | Effort: กลาง–สูง)` --references--> `prewarmFirstSegmentTts()`  [INFERRED]
  docs/research/3am-stories-deep-research.md → src/lib/ai/tts.ts
- `Edit Log` --references--> `GameStage()`  [INFERRED]
  Context/Edit-Log.md → src/components/GameStage.tsx
- `งานค้าง / Next Action` --references--> `StartScreen()`  [INFERRED]
  Context/Status.md → src/components/StartScreen.tsx
- `Edit Log` --references--> `MinimalMinimap()`  [INFERRED]
  Context/Edit-Log.md → src/components/stage/MinimalMinimap.tsx

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **ElevenLabs Real-Time Streaming Architecture** — agent_skills_text_to_speech_skill_eleven_v4_turbo, agent_skills_text_to_speech_skill_eleven_flash_v2_5, agent_skills_text_to_speech_references_streaming_dialogue_ws, agent_skills_text_to_speech_references_streaming_stream_input_ws [EXTRACTED 1.00]
- **iVoice Voice-First Narrative & Spatial Audio Pipeline** — agent_rules_ivoice_ai_game_master, agent_rules_ivoice_eleven_v3_tts, agent_rules_ivoice_spatial_soundscape, agent_rules_ivoice_voice_first_stage [EXTRACTED 1.00]
- **Paimon Companion & Realtime Map Vertical Slice** — docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_paimon_companion, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_dual_display_modes, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_scenemap_delta, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_rubber_plantation [EXTRACTED 1.00]
- **Anti-Slop & Intentional Visual Design Principles** — agent_skills_antislop_ui_skill_color_restraint, agent_skills_antislop_ui_skill_purposeful_decoration, agent_skills_frontend_design_skill_subject_grounding, agent_skills_frontend_design_skill_restraint_and_copy [INFERRED 0.85]
- **Co-op Asymmetric Drama & Latency Masking Loop** — tasks_plan_phase3_multiplayer_coop_room_architecture, tasks_plan_phase4_game_feel_turn_processing_beat, tasks_plan_phase4_game_feel_secret_whisper, docs_claude_brainstorm_brief_asymmetric_audio [INFERRED 0.85]
- **Bounded Sandbox Narrative Contract** — docs_story_design_rules_bounded_sandbox, docs_story_design_rules_anti_godmoding, docs_story_authoring_truth_sheet, docs_superpowers_specs_2026_12_11_ivoice_gameplay_overhaul_design_two_frame_engine [INFERRED 0.95]

## Communities (85 total, 5 thin omitted)

### Community 0 - "rate-limit.ts"
Cohesion: 0.14
Nodes (20): transcribeSpeechMock, GET(), checkPasscodeGate(), checkPluginLicenseGate(), checkRateLimit(), decodeHeaderValue(), enforceBucketCap(), extractPluginApiKey() (+12 more)

### Community 1 - "scene-map.ts"
Cohesion: 0.22
Nodes (15): MinimalMinimapProps, StageNotesDrawerProps, applyMapDelta(), cloneSceneMap(), ensureEdge(), getAdjacentNodes(), getSpottedItemsAtNode(), hasEdge() (+7 more)

### Community 2 - "room-store.ts"
Cohesion: 0.05
Nodes (71): extractPlayerId(), GET(), maxDuration, POST(), ROOM_POLL_HEADERS, RoomControlSchema, CaseTapeSummaryProps, SecretRoleRevealProps (+63 more)

### Community 3 - "Audio Engine & TTS Types"
Cohesion: 0.06
Nodes (20): 4. TTS Cascade & Spatial Audio, 3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน), Feature 1: Instant Diegetic Audio Filler (`<100ms` Feedback), Feature 2: Optional "Voice-First / Dead Air Pressure" Mode, Feature 3: Player Voice Echo (RAM-Only Replay ผ่าน Horror DSP), TypewriterSubtitleProps, TtsRequest, ActiveSfxEntry (+12 more)

### Community 4 - "AI Story Director Core"
Cohesion: 0.09
Nodes (45): applyWorldStateUpdate(), buildDirectorSystemPrompt(), buildFallbackClimaxCrisis(), buildForcedTimeoutSegment(), buildGenericDemoTurn(), buildPacingDirective(), buildPrematureEndingInterruption(), buildRubberPlantationDemoTurn() (+37 more)

### Community 5 - "Soundscape Audio Unit Tests"
Cohesion: 0.06
Nodes (17): AudioContextStub, makeAudioBuffer(), MockAnalyserNode, MockAudioBuffer, MockAudioBufferSourceNode, MockAudioContext, MockAudioNode, MockAudioParam (+9 more)

### Community 6 - "สตอรี่บอร์ด: หมอผีล่าค่าหัว คืนลอยกระทงผีดุ"
Cohesion: 0.05
Nodes (41): 10. ลำดับการทำ, 11. ตัวเลขที่ต้องเช็กตอนเทส, 12. ความเสี่ยง, 1. ภาพรวม, 2.1 ของติดตัว (ทุกคนพกเหมือนกัน), 2.2 สายถนัด (เลือกตอนเริ่ม คนละ 1 สาย ซ้ำกันได้), 2.3 พลังหมอผี, 2. หมอผี (+33 more)

### Community 7 - "Rubber Plantation Map Rules"
Cohesion: 0.07
Nodes (38): addZone(), applyRubberSceneRules(), BEDROOM_NODE, BOAT_ENDING_IDS, CANAL_RETURN_NODE, capPaimonLine(), cleanRubberText(), DANGER_ZONES (+30 more)

### Community 8 - "GameStage.tsx"
Cohesion: 0.11
Nodes (44): Home(), countKeyCluesFound(), GameStage(), WakeLockSentinelLike, MultiplayerLobbyProps, clearMultiplayerSession(), MultiplayerStage(), readMultiplayerSession() (+36 more)

### Community 9 - "Custom Episode Generator & Schema"
Cohesion: 0.07
Nodes (55): @google/genai@^3.6.1, @google/genai, buildDefaultCompanionMode(), buildDefaultSceneMap(), buildFallbackCustomBlueprint(), buildGeneratorPrompt(), buildThinkingConfig(), callLocalOpenAiEpisodeGenerator() (+47 more)

### Community 10 - "Hands-Free Driving Mode (Auto-Listen + Wake Lock)"
Cohesion: 0.22
Nodes (7): Room Store Adapter (In-Memory / KV), VHS CaseTapeSummary Share Card, Dynamic WorldState Atmosphere & SFX Pack, Episode #2: Highway 2AM (คลื่นแทรกบนทางด่วนตีสอง), LocalStorage Save/Resume & Endings Collection, Health Endpoint & Structured Telemetry, Phase 1-3 Execution & Verification Checklist

### Community 11 - "tts.ts"
Cohesion: 0.10
Nodes (36): buildEffectiveDeliveryNote(), buildOpenAiInstructions(), callElevenLabsTts(), ELEVENLABS_COMPANION_STABILITY_BY_MOOD, ELEVENLABS_STABILITY_BY_MOOD, escapeXml(), extractActingCues(), geminiTtsKeyCooldowns (+28 more)

### Community 12 - "Local GPU TTS FastAPI Server"
Cohesion: 0.10
Nodes (7): _get_device(), health(), _load_tts_engine(), _resolve_reference(), synthesize(), _synthesize_sync(), SynthesizeRequest

### Community 13 - "stages.test.tsx"
Cohesion: 0.15
Nodes (16): @testing-library/jest-dom, @testing-library/react, MinimalMinimap(), truncateLabel(), formatCompactLocation(), StageHeader(), StageHeaderProps, OverlayTab (+8 more)

### Community 14 - "package.json"
Cohesion: 0.12
Nodes (21): devDependencies, jsdom@^31.0.1, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, @testing-library/jest-dom@^6.9.1, @testing-library/react@^16.3.3, @types/node@^20, @types/react@^19 (+13 more)

### Community 15 - "API Key Pool & Retry"
Cohesion: 0.22
Nodes (16): BYOK_GEMINI_HEADER, byokGeminiStorage, getByokGeminiKey(), getOrderedGeminiKeys(), isAuthError(), isNonFailoverError(), isRateLimitError(), keyCooldowns (+8 more)

### Community 16 - "Start Screen & Local Progress"
Cohesion: 0.25
Nodes (21): clearSavedRun(), deleteCustomStory(), endingsKey(), getCustomStoryById(), getLastRunMemory(), memoryKey(), parseCustomStories(), parseEndingIds() (+13 more)

### Community 17 - "eval-director.mjs"
Cohesion: 0.06
Nodes (26): actingTagRatePct, allPassed, allTurns, applyTurnToState(), args, avgLatencyMs, cleanDisplaySegments, coopAntiSpoilerPct (+18 more)

### Community 18 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 19 - "Opening Voice Batch Generator"
Cohesion: 0.18
Nodes (19): ALLOWED_ELEVENLABS_TAGS, checkElevenLabsQuota(), ELEVENLABS_STABILITY_BY_MOOD, ELEVENLABS_VOICE_MAP, GEMINI_VOICE_MAP, getEnvKeys(), LINES, main() (+11 more)

### Community 20 - "ElevenLabs TTS Acting & Streaming"
Cohesion: 0.15
Nodes (13): ElevenLabs eleven_v3 Thai Voice Acting, Text to Dialogue WebSocket (/v1/text-to-dialogue/stream-input), TTS Streaming Audio Guide, TTS Stream-Input WebSocket (/stream-input), TTS Voice Settings Guide, VoiceSettings Parameters, TTS Audio Effects Spec (EffectsSpecInput), eleven_flash_v2_5 TTS Model (+5 more)

### Community 21 - "Anti-Slop UI Design Rules"
Cohesion: 0.14
Nodes (5): antislop.md Core Rules, antislop-ui Skill, UI Skill Delivery Checklist, Apache License 2.0, frontend-design Skill

### Community 22 - "Runtime Package Dependencies"
Cohesion: 0.12
Nodes (16): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, lucide-react@^1.85.0, msedge-tts@^2.1.1, next@16.4.6, react@19.3.0, react-dom@19.3.0 (+8 more)

### Community 23 - "recap-generator.ts"
Cohesion: 0.20
Nodes (16): buildDemoStoryRecap(), buildFallbackMvpTag(), buildRecapPrompt(), buildRecapThinkingConfig(), cleanSnippet(), formatRecapShareText(), GeminiRecapPayloadSchema, generateStoryRecap() (+8 more)

### Community 24 - "MultiplayerLobby.tsx"
Cohesion: 0.11
Nodes (37): งานค้าง / Next Action, class-variance-authority, lucide-react, react, metadata, SdkPage(), CustomEpisodeStudio(), DURATION_OPTIONS (+29 more)

### Community 25 - "test-ink.mjs"
Cohesion: 0.25
Nodes (7): inkjs@^2.4.0, inkjs, compiler, fileContent, inkTsPath, match, runPath()

### Community 26 - "Latex Shed Scene Backdrop"
Cohesion: 0.27
Nodes (11): Metal Latex Coagulation Trays, Hanging Rubber Sheets on Bamboo Poles, Eerie Abandoned Twilight Atmosphere, Unlit Rusted Kerosene Storm Lantern, Latex-Stained Metal Buckets, Rubber Sheet Processing Workflow, Hand-Cranked Rubber Roller Mangle, Misty Rubber Tree Plantation and Muddy Path (+3 more)

### Community 27 - "Project Rules & Agent Setup"
Cohesion: 0.20
Nodes (7): .agent Workspace Configuration, Project iVoice, GitHub to Vercel Auto-Deployment, World-State Sandbox & AI Game Master, inkjs Deterministic Narrative Fallback, Project iVoice Agent Rules, Next.js 16 + TypeScript + Tailwind v4 Stack

### Community 28 - "Rules.md"
Cohesion: 0.18
Nodes (8): Sub-Agent: `designer`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`, Sub-Agent: `qa`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`

### Community 29 - "NPM Build & Test Scripts"
Cohesion: 0.18
Nodes (11): scripts, build, dev, eval:director, generate:sfx, lint, start, test (+3 more)

### Community 30 - "Apartment 904 Scene Backdrop"
Cohesion: 0.31
Nodes (9): High-Rise Balcony Railing, Cool Slate Rainlight vs Warm Amber Lamp Lighting Contrast, Shadowed Kitchenette Counter Area, Dark Minimalist Living Room with Sofa, Coffee Table, and Rug, Blurred Nocturnal City Skyline and Storm Clouds, Rainy Night Noir Solitude and Urban Isolation Mood, Floor-to-Ceiling Rain-Streaked Glass Windows, Apartment 904 Nighttime Interior Scene (+1 more)

### Community 31 - "Vault B2 Scene Backdrop"
Cohesion: 0.36
Nodes (8): Black Tactical Duffel Bag, Reinforced Concrete Vault Antechamber, Handheld Two-Way Radio, Vault B2 Background Image (bg-vault-b2.jpg), Overhead Fluorescent Lighting, Red Security Warning Beacon, Brushed Steel Worktable, Heavy Steel Vault Door

### Community 32 - "Floor 2 Bedroom Scene Art"
Cohesion: 0.27
Nodes (9): Stained Bed with Tattered Mosquito Net & Reed Mat, Open Wooden Double-Door Framing, Female Ghost Apparition in Traditional Thai Dress, Cold Moonlight vs. Decaying Interior Horror Mood, Floor 2 Bedroom Scene (floor2-bedroom.jpg), Broken Louvered Window & Moonlight Shaft, Wooden Vanity Table with Cracked Mirror & Draped Chair, Ajar Ornate Wooden Wardrobe (+1 more)

### Community 33 - "tts.test.ts"
Cohesion: 0.14
Nodes (15): {
  mockGenerateContent,
  mockAfter,
  mockBlobGet,
  mockBlobPut,
  mockEdgeToStream,
}, blobPathForKey(), CachedTtsAudio, CacheLayer, getCachedTtsAudio(), globalForTtsCache, isTtsBlobCacheEnabled(), maybeMarkTtsBlobDegraded() (+7 more)

### Community 34 - "Paimon & Realtime Map Specs"
Cohesion: 0.25
Nodes (3): Paimon & Realtime Map Implementation Plan, MinimalMinimap SVG HUD, Rubber Plantation Showcase Episode (บ้านร้างในป่ายาง)

### Community 35 - "TypewriterSubtitle.tsx"
Cohesion: 0.25
Nodes (11): InventoryPanel(), InventoryPanelProps, ITEM_ICON_RULES, resolveInventoryIcon(), getReducedMotionServerSnapshot(), getReducedMotionSnapshot(), segmentThaiFallback(), segmentWords() (+3 more)

### Community 36 - "House Back Exterior Scene Art"
Cohesion: 0.28
Nodes (9): Small Wooden Stool with Glowing Brass Ritual Offering Bowl, Dilapidated Raised Wooden Veranda Overgrown with Vines, Traditional Clay Water Jars Beneath House Stilts, Establishing Exterior Backdrop for Haunted Rubber-Plantation Episode, house-back.jpg (Haunted Rubber Plantation Stilt House Exterior), Ajar Wooden Doorway with Eerie Red Interior Glow and Wooden Ladder, Misty Nighttime Rubber Tree Plantation with Tapped Trunks and Latex Cups, Cold Misty Moonlight Contrasted with Ominous Crimson Doorway Glow (+1 more)

### Community 37 - "House Front Exterior Scene Art"
Cohesion: 0.28
Nodes (7): Bats Above Stormy Sky, Red-Lit Open Doorway, Misty Forest Floor and Muddy Path, Ominous Haunted Horror Mood, Tapped Rubber Trees with Latex Cups, Abandoned Thai Wooden Stilt House, Wooden Front Staircase and Porch

### Community 38 - "Highway 2AM Scene Backdrop"
Cohesion: 0.39
Nodes (7): Amber Dual-Arm Streetlights, Drifting Mist and Wet Reflections, Eerie Nocturnal Solitude and Suspense, Overhead Highway Sign Gantry, bg-highway-2am.jpg (Highway 2AM Background), Unlit Toll Plaza Silhouette, Wet Multi-Lane Asphalt Highway

### Community 39 - "Canal Boat Scene Art"
Cohesion: 0.32
Nodes (7): Eerie Suspenseful Canal Mood, Misty Tropical Canal Banks, Overcast Moonlit Night Sky, Canal Boat Scene Illustration, Distant Lantern-Lit Stilt Hut, Concentric Water Ripples, Empty Wooden Canal Boat

### Community 40 - "Floor 1 Shrine Scene Art"
Cohesion: 0.43
Nodes (7): Slatted Bamboo Cot (Khae), Smoking Floor Incense Pot, Moonlit Folk-Horror Atmosphere, Sacred Yantra Cloth (Pha Yant), Floor 1 Shrine Room (Rubber House), Weathered Slatted Timber Interior, Wooden Wall Shrine Shelf

### Community 41 - "Riverbank Clear Scene Art"
Cohesion: 0.29
Nodes (7): Eerie Unoccupied Mood, Low-Lying Mist and Canopy Light, Latex Collection Cups, Wet Leaf-Strewn Bank Path, Dark Riverbank Water, Tapped Rubber Trees, Riverbank Clear Scene (Rubber Plantation)

### Community 42 - "elevenlabs-keys.ts"
Cohesion: 0.13
Nodes (24): maxDuration, POST(), SttBodySchema, BYOK_ELEVENLABS_HEADER, byokElevenLabsStorage, ElevenLabsPoolHealth, getAvailableElevenLabsKeys(), getByokElevenLabsKey() (+16 more)

### Community 43 - "CaseTapeSummary.tsx"
Cohesion: 0.29
Nodes (6): CaseTapePlayer, CaseTapeSummary(), handleGenerateRecap(), CaseTapeTrustItem, normalizeClue(), resolveEndingTier()

### Community 45 - "Menu School Horror Backdrop"
Cohesion: 0.48
Nodes (6): menu-bg.jpg Menu Backdrop, Solitary Lit Top-Floor Window, Night Rain and Dense Fog, Four-Story Weathered School Building, Utility Poles and Tropical Palms, Wet Reflective Concrete Courtyard

### Community 46 - "Capsized Canal Boat Scene Art"
Cohesion: 0.52
Nodes (7): Canal Accident Story Beat, Capsized Wooden Boat, Misty Jungle Canal, Floating Lit Flashlight, Ominous Nighttime Mystery Mood, Capsized Canal Boat Scene, Distant Canal Stilt Hut

### Community 47 - "Floor 2 Widow Scene Art"
Cohesion: 0.62
Nodes (5): Weathered Louvered Wooden Windows, Floor 2 Widow Scene Illustration, Volumetric Cool Light Shafts and Dust Motes, Shadowed Widow Apparition Figure, Decaying Second-Floor Wooden Corridor

### Community 48 - "Root Layout & Typography"
Cohesion: 0.22
Nodes (6): cormorant, ibmPlexMono, inter, metadata, notoSansThai, notoSerifThai

### Community 49 - "ElevenLabs Sound Effects Skill"
Cohesion: 0.33
Nodes (5): Spatial Soundscape & Foley Engine, SFX Audio Output Formats, SFX Conversion Parameters, eleven_text_to_sound_v3 (SFX v3), ElevenLabs Sound Effects Skill

### Community 50 - "ElevenLabs CLI & SDK Setup"
Cohesion: 0.33
Nodes (5): ELEVENLABS_API_KEY & Onboard Auth, @elevenlabs/cli Tool, @elevenlabs/elevenlabs-js SDK, Sound Effects Installation Guide, TTS Installation & Migration Guide

### Community 51 - "eslint.config.mjs"
Cohesion: 0.33
Nodes (5): eslintConfig, eslint@^9, eslint-config-next@16.4.6, eslint, eslint-config-next

### Community 52 - "Muddy Riverbank Scene Art"
Cohesion: 0.60
Nodes (5): Lit Flashlight on Muddy Riverbank, Misty Nocturnal Rubber Plantation, Riverbank Scene (Rubber House), Tapped Rubber Trees with Latex Cups, Dark Muddy Riverbank and Water Edge

### Community 53 - "coverage.spec.ts"
Cohesion: 0.13
Nodes (11): @playwright/test@^1.65.2, @playwright/test, RUBBER_PLANTATION_BLUEPRINT, buildSilentWavBase64(), MockSpeechRecognition, RecInstance, SILENT_WAV_BASE64, SILENT_WAV_BUFFER (+3 more)

### Community 54 - "ink-engine.ts"
Cohesion: 0.23
Nodes (11): StageActionBarProps, TieredStoryChoice, advanceInkStory(), createStoryInstance(), getCompiledStoryJson(), getCurrentInkChoices(), InkAdvanceResult, matchChoiceIndexFromText() (+3 more)

### Community 55 - "health/route.ts"
Cohesion: 0.28
Nodes (16): ElevenLabsKeyProbe, GET(), LiveProbeResult, runLiveProbe(), getAllElevenLabsKeys(), getElevenLabsKeyCount(), getElevenLabsPoolHealth(), getAllGeminiKeys() (+8 more)

### Community 56 - "useVoiceInput.ts"
Cohesion: 0.09
Nodes (20): arrayBufferToBase64(), blobToBase64(), isInteractiveTarget(), isMediaRecorderSupported(), isSpeechRecognitionSupported(), isVoiceInputSupported(), MIC_ECHO_GUARD_MS, pickRecorderMimeType() (+12 more)

### Community 57 - "thai-tts-normalize.ts"
Cohesion: 0.20
Nodes (14): ALLOWED_ELEVENLABS_TAGS, digitsToThaiSequence(), EARLY_HOURS_THAI, formatThaiClock(), isTinyOrphanChunk(), NIGHT_HOURS_THAI, normalizeThaiForTts(), NormalizeThaiOptions (+6 more)

### Community 59 - "Spec & Plan: Voice Immersion Pack (Inspired by *3AM Stories*)"
Cohesion: 0.07
Nodes (25): 1. Executive Summary (ข้อค้นพบสำคัญที่สุด), 1) Player Voice Echo / Replay ใน Browser Memory (Impact: สูงมาก | Effort: ต่ำ), 2.1 ข้อมูลโปรเจกต์และผู้พัฒนา, 2.2 สถาปัตยกรรมเทคนิค & การเปิดเผยเรื่อง AI, 2.3 Breakdown ด้าน Latency (ทำไมเกมถึงรู้สึก "ไวและสมจริง"), 2.4 Breakdown กลไกเกมเพลย์และ UI (จาก Press Kit Screenshots), 2) Instant Diegetic Audio Filler กลบ Latency ระหว่างรอ LLM (Impact: สูงมาก | Effort: ต่ำ), 2. Primary-Source Breakdown: *3AM Stories* (+17 more)

### Community 62 - "vitest"
Cohesion: 0.19
Nodes (8): vitest, CLUBROOM_404_BLUEPRINT, createInitialGameState(), INITIAL_CLUBROOM_WORLD_STATE, DirectorTurnResponse, MockPlayer, SILENT_WAV_BASE64, SILENT_WAV_BUFFER

### Community 63 - "opengraph-image.tsx"
Cohesion: 0.40
Nodes (3): alt, contentType, size

### Community 64 - "routes.test.ts"
Cohesion: 0.16
Nodes (21): maxDuration, GenerateRequestSchema, maxDuration, POST(), maxDuration, POST(), RequestSchema, mockedGenerateNextTurn (+13 more)

### Community 65 - "sessions/turn/route.ts"
Cohesion: 0.22
Nodes (18): zod, POST(), StartSessionSchema, maxDuration, POST(), TurnRequestSchema, StoryBlueprintSchema, applyHostContextToState() (+10 more)

### Community 66 - "v1/tts/route.ts"
Cohesion: 0.19
Nodes (18): mockedGenerateNextTurn, mockedGenerateStoryRecap, maxDuration, OPTIONS(), POST(), OPTIONS(), OPTIONS(), OPTIONS() (+10 more)

### Community 67 - "StartScreen.tsx"
Cohesion: 0.20
Nodes (15): Edit Log, EndingsProgress(), VisualModeToggle(), BUILTIN_SUMMARIES, MenuPanel, OptionSwitch(), PANEL_TITLES, StartScreen() (+7 more)

### Community 68 - "guardApiRequest"
Cohesion: 0.21
Nodes (15): nextConfig, next, ActionSchema, POST(), JoinRoomSchema, POST(), CreateRoomSchema, POST() (+7 more)

### Community 70 - "registry.ts"
Cohesion: 0.21
Nodes (12): CustomEpisodeStudioProps, GeneratedPreview, APARTMENT_904_BLUEPRINT, INITIAL_APARTMENT_WORLD_STATE, HIGHWAY_2AM_BLUEPRINT, INITIAL_HIGHWAY_WORLD_STATE, INITIAL_RUBBER_PLANTATION_WORLD_STATE, ALL_BLUEPRINTS (+4 more)

### Community 71 - "rubber-plantation.test.ts"
Cohesion: 0.16
Nodes (6): @vitejs/plugin-react@^6.3.1, @vitejs/plugin-react, API_KEY, ASSETS, FORCE, RULES_PATH

### Community 72 - "stories/types.ts"
Cohesion: 0.14
Nodes (13): CastMember, CastRegister, CompanionConfig, CrisisEvent, EndingOutcome, MapItemStatus, MapNodeKind, MapNodeStatus (+5 more)

### Community 73 - "Local F5-TTS-Thai / ThonburianTTS Server"
Cohesion: 0.20
Nodes (7): Story Cartridge Format (.ivoice.json), Structured Turn Events (events[]), Headless Plug-in Engine API (/api/v1/*), Local F5-TTS-Thai / ThonburianTTS Server, Local TTS Python Stack (f5-tts-th + FastAPI), Official Quest 4-Checkpoint Roadmap, Checkpoint 4 Kids Classroom Workshop & BYOK

### Community 74 - "options.ts"
Cohesion: 0.29
Nodes (8): VisualModeToggleProps, DEFAULT_OPTIONS, GameOptions, listeners, notify(), subscribe(), useGameOptions(), VisualMode

### Community 75 - "Architecture & Core Modules"
Cohesion: 0.22
Nodes (9): 1. Frontend Stage & UI, 2. AI Game Master & Narrative Engine, 3. Built-in Episodes (`src/stories/registry.ts`), 5. Multiplayer, Persistence & API Surface, Architecture & Core Modules, Non-Obvious Rules & Pitfalls, Project iVoice — Project Context, Start Here (Knowledge Graph & Context Pointers) (+1 more)

### Community 76 - "Project iVoice"
Cohesion: 0.25
Nodes (5): Next.js 16 Agent Rules, Infected Tape / Werewolf Social Deduction Mode, Canonical AI_RULES Block, Five Canonical Story Themes, Project iVoice

### Community 77 - "Rules — Single-PM + Sub-Agent Hybrid"
Cohesion: 0.29
Nodes (7): 1. แชทเดียวจบ (`PM` Single Chat), 2. การแตกงานคุม Context, 3. แนวคิดการทำงาน, 4. Verification Gate, 5. ข้อห้ามเด็ดขาด, 6. การติดตามงาน (Repo-First), Rules — Single-PM + Sub-Agent Hybrid

### Community 78 - "StoryBlueprint Cartridge Schema"
Cohesion: 0.40
Nodes (4): StoryBlueprint Cartridge Schema, Story Registry (src/stories/registry.ts), Custom Episode Studio & Sanitizer, Procedural Endless Episode Generator

### Community 79 - "WaveformVisualizer.tsx"
Cohesion: 0.53
Nodes (5): getReducedMotionServerSnapshot(), getReducedMotionSnapshot(), subscribeReducedMotion(), WaveformVisualizer(), WaveformVisualizerProps

### Community 80 - "Sub-Agent: `developer`"
Cohesion: 0.40
Nodes (4): Sub-Agent: `developer`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`

### Community 81 - "Sub-Agent: `researcher`"
Cohesion: 0.40
Nodes (4): Sub-Agent: `researcher`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`

### Community 82 - "Project Status"
Cohesion: 0.40
Nodes (5): Pointer เอกสารหลัก (Single Source of Truth), Project Status, ข้อจำกัดและข้อควรระวัง, คำสั่งตรวจที่มีอยู่จริง (`package.json`), ผล Baseline Check ล่าสุด (2026-12-16)

### Community 83 - "state.ts"
Cohesion: 0.60
Nodes (4): applyTurnToGameState(), clamp(), truncate(), HistoryEntry

### Community 84 - "NarrationSegment"
Cohesion: 0.67
Nodes (3): PlayQueueOptions, DirectorTurnOptions, NarrationSegment

## Knowledge Gaps
- **37 isolated node(s):** `Infected Tape / Werewolf Social Deduction Mode`, `Structured Turn Events (events[])`, `Five Canonical Story Themes`, `Local TTS Python Stack (f5-tts-th + FastAPI)`, `Room Store Adapter (In-Memory / KV)` (+32 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 502 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `HorrorAudioEngine` connect `Audio Engine & TTS Types` to `Soundscape Audio Unit Tests`, `GameStage.tsx`, `stages.test.tsx`, `MultiplayerLobby.tsx`, `useVoiceInput.ts`, `Spec & Plan: Voice Immersion Pack (Inspired by *3AM Stories*)`?**
  _High betweenness centrality (0.105) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `HorrorAudioEngine` (e.g. with `4. TTS Cascade & Spatial Audio` and `3. เทียบจุดต่อจุด: *3AM Stories* vs Project iVoice`) actually correct?**
  _`HorrorAudioEngine` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Infected Tape / Werewolf Social Deduction Mode`, `Structured Turn Events (events[])`, `Five Canonical Story Themes` to the rest of the system?**
  _37 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `rate-limit.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1396011396011396 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `rate-limit.ts`, `scene-map.ts`, `room-store.ts`, `AI Story Director Core`, `Soundscape Audio Unit Tests`, `Rubber Plantation Map Rules`, `GameStage.tsx`, `Custom Episode Generator & Schema`, `tts.ts`, `stages.test.tsx`, `package.json`, `API Key Pool & Retry`, `recap-generator.ts`, `tts.test.ts`, `elevenlabs-keys.ts`, `useVoiceInput.ts`, `thai-tts-normalize.ts`, `routes.test.ts`, `sessions/turn/route.ts`, `v1/tts/route.ts`, `registry.ts`, `rubber-plantation.test.ts`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `generateNextTurn()` (e.g. with `2. AI Game Master & Narrative Engine` and `routes.test.ts`) actually correct?**
  _`generateNextTurn()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `room-store.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05490296220633299 - nodes in this community are weakly interconnected._