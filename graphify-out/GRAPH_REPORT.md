# Graph Report - iVoice  (2026-12-21)

## Corpus Check
- 178 files · ~185,407 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 3, .example 1, .webmanifest 1)

## Summary
- 1754 nodes · 4464 edges · 92 communities (84 shown, 8 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 141 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b31acfa9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- rate-limit.ts
- stories/types.ts
- room-store.test.ts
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
- devDependencies
- API Key Pool & Retry
- StartScreen.tsx
- recap-generator.ts
- TypeScript Compiler Config
- Opening Voice Batch Generator
- ElevenLabs TTS Acting & Streaming
- Anti-Slop UI Design Rules
- Runtime Package Dependencies
- ghost-bounty-combat.ts
- MultiplayerLobby.tsx
- tts-cache.ts
- Latex Shed Scene Backdrop
- Project Rules & Agent Setup
- Sub-Agent: `designer`
- NPM Build & Test Scripts
- Apartment 904 Scene Backdrop
- Vault B2 Scene Backdrop
- Floor 2 Bedroom Scene Art
- MultiplayerLobby.tsx
- Paimon & Realtime Map Specs
- ghost-bounty-combat.ts
- House Back Exterior Scene Art
- House Front Exterior Scene Art
- Highway 2AM Scene Backdrop
- Canal Boat Scene Art
- Floor 1 Shrine Scene Art
- Riverbank Clear Scene Art
- room-store.ts
- room-store.ts
- Planning & Task Breakdown Skill
- Menu School Horror Backdrop
- Capsized Canal Boat Scene Art
- Floor 2 Widow Scene Art
- layout.tsx
- ElevenLabs Sound Effects Skill
- ElevenLabs CLI & SDK Setup
- package.json
- Muddy Riverbank Scene Art
- vitest
- getStorageAdapter
- thai-tts-normalize.ts
- MultiplayerStage
- CaseTapeSummary.tsx
- createGameState
- createBlobAdapter
- health/route.ts
- MultiplayerLobby
- SdkPlayground.tsx
- sessions/turn/route.ts
- registry.ts
- guardApiRequest
- PITCH_SCRIPT_90S.md
- ink-engine.ts
- pcm16ToWavBase64
- stories/types.ts
- Local F5-TTS-Thai / ThonburianTTS Server
- Button
- Architecture & Core Modules
- StoryBlueprint Cartridge Schema
- Rules — Single-PM + Sub-Agent Hybrid
- RoomError
- WaveformVisualizer.tsx
- Sub-Agent: `developer`
- Sub-Agent: `researcher`
- Project Status
- room-store.test.ts
- GameState
- createRedisAdapter
- v1/tts/route.ts
- GameOptionsPanel.tsx
- Rules.md
- Sub-Agent: `qa`
- @elevenlabs/elevenlabs-js
- TypewriterSubtitle.tsx

## God Nodes (most connected - your core abstractions)
1. `HorrorAudioEngine` - 77 edges
2. `generateNextTurn()` - 55 edges
3. `GameStage()` - 47 edges
4. `MultiplayerStage()` - 40 edges
5. `StartScreen()` - 38 edges
6. `Button` - 35 edges
7. `guardApiRequest()` - 33 edges
8. `vitest` - 33 edges
9. `StoryBlueprint` - 32 edges
10. `getEnvLimit()` - 32 edges

## Surprising Connections (you probably didn't know these)
- `2. AI Game Master & Narrative Engine` --references--> `generateNextTurn()`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/ai/director.ts
- `Edit Log` --references--> `extractFirstSegmentFromPartialJson()`  [INFERRED]
  Context/Edit-Log.md → src/lib/ai/director.ts
- `3. เทียบจุดต่อจุด: *3AM Stories* vs Project iVoice` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/research/3am-stories-deep-research.md → src/lib/audio/soundscape.ts
- `Feature 1: Instant Diegetic Audio Filler (`<100ms` Feedback)` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/superpowers/specs/2026-12-16-improv-voice-immersion-spec.md → src/lib/audio/soundscape.ts
- `Feature 3: Player Voice Echo (RAM-Only Replay ผ่าน Horror DSP)` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/superpowers/specs/2026-12-16-improv-voice-immersion-spec.md → src/lib/audio/soundscape.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **ElevenLabs Real-Time Streaming Architecture** — agent_skills_text_to_speech_skill_eleven_v4_turbo, agent_skills_text_to_speech_skill_eleven_flash_v2_5, agent_skills_text_to_speech_references_streaming_dialogue_ws, agent_skills_text_to_speech_references_streaming_stream_input_ws [EXTRACTED 1.00]
- **iVoice Voice-First Narrative & Spatial Audio Pipeline** — agent_rules_ivoice_ai_game_master, agent_rules_ivoice_eleven_v3_tts, agent_rules_ivoice_spatial_soundscape, agent_rules_ivoice_voice_first_stage [EXTRACTED 1.00]
- **Paimon Companion & Realtime Map Vertical Slice** — docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_paimon_companion, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_dual_display_modes, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_scenemap_delta, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_rubber_plantation [EXTRACTED 1.00]
- **Anti-Slop & Intentional Visual Design Principles** — agent_skills_antislop_ui_skill_color_restraint, agent_skills_antislop_ui_skill_purposeful_decoration, agent_skills_frontend_design_skill_subject_grounding, agent_skills_frontend_design_skill_restraint_and_copy [INFERRED 0.85]
- **Co-op Asymmetric Drama & Latency Masking Loop** — tasks_plan_phase3_multiplayer_coop_room_architecture, tasks_plan_phase4_game_feel_turn_processing_beat, tasks_plan_phase4_game_feel_secret_whisper, docs_claude_brainstorm_brief_asymmetric_audio [INFERRED 0.85]
- **Bounded Sandbox Narrative Contract** — docs_story_design_rules_bounded_sandbox, docs_story_design_rules_anti_godmoding, docs_story_authoring_truth_sheet, docs_superpowers_specs_2026_12_11_ivoice_gameplay_overhaul_design_two_frame_engine [INFERRED 0.95]

## Communities (92 total, 8 thin omitted)

### Community 0 - "rate-limit.ts"
Cohesion: 0.13
Nodes (21): transcribeSpeechMock, GET(), checkPasscodeGate(), checkPluginLicenseGate(), checkRateLimit(), decodeHeaderValue(), enforceBucketCap(), extractPluginApiKey() (+13 more)

### Community 1 - "stories/types.ts"
Cohesion: 0.18
Nodes (16): MinimalMinimapProps, StageNotesDrawerProps, applyMapDelta(), ensureEdge(), getAdjacentNodes(), getSpottedItemsAtNode(), hasEdge(), isEdgeBlocked() (+8 more)

### Community 2 - "room-store.test.ts"
Cohesion: 0.15
Nodes (29): extractPlayerId(), POST(), ROOM_POLL_HEADERS, RoomControlSchema, applyStartRoom(), assignSecretRoles(), buildVoteVerdict(), castSuspectVote() (+21 more)

### Community 3 - "Audio Engine & TTS Types"
Cohesion: 0.06
Nodes (21): 4. TTS Cascade & Spatial Audio, 3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน), Feature 1: Instant Diegetic Audio Filler (`<100ms` Feedback), Feature 2: Optional "Voice-First / Dead Air Pressure" Mode, Feature 3: Player Voice Echo (RAM-Only Replay ผ่าน Horror DSP), TypewriterSubtitleProps, TtsRequest, ActiveSfxEntry (+13 more)

### Community 4 - "AI Story Director Core"
Cohesion: 0.08
Nodes (51): applyWorldStateUpdate(), buildDirectorSystemPrompt(), buildFallbackClimaxCrisis(), buildForcedTimeoutSegment(), buildGenericDemoTurn(), buildPacingDirective(), buildPrematureEndingInterruption(), buildRubberPlantationDemoTurn() (+43 more)

### Community 5 - "Soundscape Audio Unit Tests"
Cohesion: 0.06
Nodes (17): AudioContextStub, makeAudioBuffer(), MockAnalyserNode, MockAudioBuffer, MockAudioBufferSourceNode, MockAudioContext, MockAudioNode, MockAudioParam (+9 more)

### Community 6 - "สตอรี่บอร์ด: หมอผีล่าค่าหัว คืนลอยกระทงผีดุ"
Cohesion: 0.05
Nodes (41): 10. ลำดับการทำ, 11. ตัวเลขที่ต้องเช็กตอนเทส, 12. ความเสี่ยง, 1. ภาพรวม, 2.1 ของติดตัว (ทุกคนพกเหมือนกัน), 2.2 สายถนัด (เลือกตอนเริ่ม คนละ 1 สาย ซ้ำกันได้), 2.3 พลังหมอผี, 2. หมอผี (+33 more)

### Community 7 - "Rubber Plantation Map Rules"
Cohesion: 0.07
Nodes (38): placeNodeOnGrid(), addZone(), applyRubberSceneRules(), BEDROOM_NODE, BOAT_ENDING_IDS, CANAL_RETURN_NODE, capPaimonLine(), cleanRubberText() (+30 more)

### Community 8 - "GameStage.tsx"
Cohesion: 0.10
Nodes (41): Home(), CaseTapeSummary(), handleGenerateRecap(), countKeyCluesFound(), resolveEndingTier(), handleGenerate(), GameStage(), handleResumeGame() (+33 more)

### Community 9 - "Custom Episode Generator & Schema"
Cohesion: 0.07
Nodes (57): buildDefaultCompanionMode(), buildDefaultSceneMap(), buildFallbackCustomBlueprint(), buildGeneratorPrompt(), buildResearchThinkingConfig(), buildThinkingConfig(), callLocalOpenAiEpisodeGenerator(), CAR_ONLY_SFX (+49 more)

### Community 10 - "Hands-Free Driving Mode (Auto-Listen + Wake Lock)"
Cohesion: 0.22
Nodes (7): Room Store Adapter (In-Memory / KV), VHS CaseTapeSummary Share Card, Dynamic WorldState Atmosphere & SFX Pack, Episode #2: Highway 2AM (คลื่นแทรกบนทางด่วนตีสอง), LocalStorage Save/Resume & Endings Collection, Health Endpoint & Structured Telemetry, Phase 1-3 Execution & Verification Checklist

### Community 11 - "tts.ts"
Cohesion: 0.09
Nodes (44): isRateLimitError(), buildEffectiveDeliveryNote(), buildOpenAiInstructions(), callElevenLabsTts(), ELEVENLABS_COMPANION_STABILITY_BY_MOOD, ELEVENLABS_STABILITY_BY_MOOD, escapeXml(), extractActingCues() (+36 more)

### Community 12 - "Local GPU TTS FastAPI Server"
Cohesion: 0.06
Nodes (10): _get_device(), health(), _load_tts_engine(), _resolve_reference(), synthesize(), _synthesize_sync(), SynthesizeRequest, OmniVoiceServer (+2 more)

### Community 13 - "stages.test.tsx"
Cohesion: 0.11
Nodes (20): @testing-library/jest-dom, @testing-library/react, MultiplayerLobbyProps, InventoryPanel(), InventoryPanelProps, ITEM_ICON_RULES, resolveInventoryIcon(), formatCompactLocation() (+12 more)

### Community 14 - "devDependencies"
Cohesion: 0.11
Nodes (23): devDependencies, jsdom@^31.0.1, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, @testing-library/jest-dom@^6.9.1, @testing-library/react@^16.3.3, @types/node@^20, @types/react@^19 (+15 more)

### Community 15 - "API Key Pool & Retry"
Cohesion: 0.21
Nodes (18): byokGeminiStorage, DEFAULT_FALLBACK_LLM_MODELS, getByokGeminiKey(), getOrderedGeminiKeys(), getOrderedGeminiLlmModels(), isAuthError(), isModelUnavailableError(), isNonFailoverError() (+10 more)

### Community 16 - "StartScreen.tsx"
Cohesion: 0.10
Nodes (39): BUILTIN_SUMMARIES, getSelectedStoryServerSnapshot(), getSelectedStorySnapshot(), MenuPanel, notifySelectedStoryListeners(), PANEL_TITLES, selectedStoryListeners, setStoredSelectedStory() (+31 more)

### Community 17 - "recap-generator.ts"
Cohesion: 0.06
Nodes (26): actingTagRatePct, allPassed, allTurns, applyTurnToState(), args, avgLatencyMs, cleanDisplaySegments, coopAntiSpoilerPct (+18 more)

### Community 18 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 19 - "Opening Voice Batch Generator"
Cohesion: 0.16
Nodes (21): msedge-tts@^2.1.1, msedge-tts, ALLOWED_ELEVENLABS_TAGS, checkElevenLabsQuota(), ELEVENLABS_STABILITY_BY_MOOD, ELEVENLABS_VOICE_MAP, GEMINI_VOICE_MAP, getEnvKeys() (+13 more)

### Community 20 - "ElevenLabs TTS Acting & Streaming"
Cohesion: 0.15
Nodes (13): ElevenLabs eleven_v3 Thai Voice Acting, Text to Dialogue WebSocket (/v1/text-to-dialogue/stream-input), TTS Streaming Audio Guide, TTS Stream-Input WebSocket (/stream-input), TTS Voice Settings Guide, VoiceSettings Parameters, TTS Audio Effects Spec (EffectsSpecInput), eleven_flash_v2_5 TTS Model (+5 more)

### Community 21 - "Anti-Slop UI Design Rules"
Cohesion: 0.14
Nodes (5): antislop.md Core Rules, antislop-ui Skill, UI Skill Delivery Checklist, Apache License 2.0, frontend-design Skill

### Community 22 - "Runtime Package Dependencies"
Cohesion: 0.12
Nodes (16): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @google/genai@^3.6.1, lucide-react@^1.85.0, next@16.4.6, react@19.3.0, react-dom@19.3.0 (+8 more)

### Community 23 - "ghost-bounty-combat.ts"
Cohesion: 0.20
Nodes (16): buildDemoStoryRecap(), buildFallbackMvpTag(), buildRecapPrompt(), buildRecapThinkingConfig(), cleanSnippet(), formatRecapShareText(), GeminiRecapPayloadSchema, generateStoryRecap() (+8 more)

### Community 24 - "MultiplayerLobby.tsx"
Cohesion: 0.12
Nodes (28): class-variance-authority, lucide-react, react, CaseTapePlayer, CaseTapeTrustItem, normalizeClue(), CustomEpisodeStudio(), DURATION_OPTIONS (+20 more)

### Community 25 - "tts-cache.ts"
Cohesion: 0.25
Nodes (7): inkjs@^2.4.0, inkjs, compiler, fileContent, inkTsPath, match, runPath()

### Community 26 - "Latex Shed Scene Backdrop"
Cohesion: 0.27
Nodes (11): Metal Latex Coagulation Trays, Hanging Rubber Sheets on Bamboo Poles, Eerie Abandoned Twilight Atmosphere, Unlit Rusted Kerosene Storm Lantern, Latex-Stained Metal Buckets, Rubber Sheet Processing Workflow, Hand-Cranked Rubber Roller Mangle, Misty Rubber Tree Plantation and Muddy Path (+3 more)

### Community 27 - "Project Rules & Agent Setup"
Cohesion: 0.20
Nodes (7): .agent Workspace Configuration, Project iVoice, GitHub to Vercel Auto-Deployment, World-State Sandbox & AI Game Master, inkjs Deterministic Narrative Fallback, Project iVoice Agent Rules, Next.js 16 + TypeScript + Tailwind v4 Stack

### Community 28 - "Sub-Agent: `designer`"
Cohesion: 0.40
Nodes (4): Sub-Agent: `designer`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`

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

### Community 33 - "MultiplayerLobby.tsx"
Cohesion: 0.13
Nodes (15): {
  mockGenerateContent,
  mockAfter,
  mockBlobGet,
  mockBlobPut,
  mockEdgeToStream,
}, blobPathForKey(), CachedTtsAudio, CacheLayer, getCachedTtsAudio(), globalForTtsCache, maybeMarkTtsBlobDegraded(), PERSISTENT_PROVIDERS (+7 more)

### Community 34 - "Paimon & Realtime Map Specs"
Cohesion: 0.25
Nodes (3): Paimon & Realtime Map Implementation Plan, MinimalMinimap SVG HUD, Rubber Plantation Showcase Episode (บ้านร้างในป่ายาง)

### Community 35 - "ghost-bounty-combat.ts"
Cohesion: 0.08
Nodes (33): BASE_CHARGES, bossPhase(), BOUNTY_TITLES, CombatEvent, CombatState, createExorcist(), createGhost(), Exorcist (+25 more)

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

### Community 42 - "room-store.ts"
Cohesion: 0.09
Nodes (31): maxDuration, maxDuration, maxDuration, maxDuration, mockedGenerateNextTurn, mockedPrewarmFirstSegmentTts, mockedSynthesizeSpeech, maxDuration (+23 more)

### Community 43 - "room-store.ts"
Cohesion: 0.16
Nodes (17): CaseTapeSummaryProps, SecretRoleRevealProps, globalForRooms, MAX_PLAYERS_PER_ROOM, RoomStorageMode, ActionTimelineEntry, PendingAction, PlayerSecretRole (+9 more)

### Community 45 - "Menu School Horror Backdrop"
Cohesion: 0.48
Nodes (6): menu-bg.jpg Menu Backdrop, Solitary Lit Top-Floor Window, Night Rain and Dense Fog, Four-Story Weathered School Building, Utility Poles and Tropical Palms, Wet Reflective Concrete Courtyard

### Community 46 - "Capsized Canal Boat Scene Art"
Cohesion: 0.52
Nodes (7): Canal Accident Story Beat, Capsized Wooden Boat, Misty Jungle Canal, Floating Lit Flashlight, Ominous Nighttime Mystery Mood, Capsized Canal Boat Scene, Distant Canal Stilt Hut

### Community 47 - "Floor 2 Widow Scene Art"
Cohesion: 0.62
Nodes (5): Weathered Louvered Wooden Windows, Floor 2 Widow Scene Illustration, Volumetric Cool Light Shafts and Dust Motes, Shadowed Widow Apparition Figure, Decaying Second-Floor Wooden Corridor

### Community 48 - "layout.tsx"
Cohesion: 0.29
Nodes (4): ibmPlexMono, ibmPlexThai, metadata, plusJakarta

### Community 49 - "ElevenLabs Sound Effects Skill"
Cohesion: 0.33
Nodes (5): Spatial Soundscape & Foley Engine, SFX Audio Output Formats, SFX Conversion Parameters, eleven_text_to_sound_v3 (SFX v3), ElevenLabs Sound Effects Skill

### Community 50 - "ElevenLabs CLI & SDK Setup"
Cohesion: 0.33
Nodes (5): ELEVENLABS_API_KEY & Onboard Auth, @elevenlabs/cli Tool, @elevenlabs/elevenlabs-js SDK, Sound Effects Installation Guide, TTS Installation & Migration Guide

### Community 51 - "package.json"
Cohesion: 0.33
Nodes (5): eslintConfig, eslint@^9, eslint-config-next@16.4.6, eslint, eslint-config-next

### Community 52 - "Muddy Riverbank Scene Art"
Cohesion: 0.60
Nodes (5): Lit Flashlight on Muddy Riverbank, Misty Nocturnal Rubber Plantation, Riverbank Scene (Rubber House), Tapped Rubber Trees with Latex Cups, Dark Muddy Riverbank and Water Edge

### Community 53 - "vitest"
Cohesion: 0.08
Nodes (26): @playwright/test@^1.65.2, @playwright/test, vitest, cloneSceneMap(), CLUBROOM_404_BLUEPRINT, createInitialGameState(), INITIAL_CLUBROOM_WORLD_STATE, applyTurnToGameState() (+18 more)

### Community 54 - "getStorageAdapter"
Cohesion: 0.24
Nodes (8): createMemoryAdapter(), getRedisConfig(), getRoomStorageMode(), getStorageAdapter(), hasBlobStorage(), isBlobDegraded(), pruneExpiredMemoryRooms(), warnIfVercelWithoutSharedStore()

### Community 55 - "thai-tts-normalize.ts"
Cohesion: 0.26
Nodes (17): ElevenLabsKeyProbe, GET(), LiveProbeResult, runLiveProbe(), getAllElevenLabsKeys(), getElevenLabsKeyCount(), getElevenLabsPoolHealth(), getAllGeminiKeys() (+9 more)

### Community 56 - "MultiplayerStage"
Cohesion: 0.09
Nodes (20): arrayBufferToBase64(), blobToBase64(), isInteractiveTarget(), isMediaRecorderSupported(), isSpeechRecognitionSupported(), isVoiceInputSupported(), MIC_ECHO_GUARD_MS, pickRecorderMimeType() (+12 more)

### Community 57 - "CaseTapeSummary.tsx"
Cohesion: 0.18
Nodes (14): ALLOWED_ELEVENLABS_TAGS, digitsToThaiSequence(), EARLY_HOURS_THAI, formatThaiClock(), isTinyOrphanChunk(), NIGHT_HOURS_THAI, normalizeThaiForTts(), NormalizeThaiOptions (+6 more)

### Community 59 - "createGameState"
Cohesion: 0.07
Nodes (26): 1. Executive Summary (ข้อค้นพบสำคัญที่สุด), 1) Player Voice Echo / Replay ใน Browser Memory (Impact: สูงมาก | Effort: ต่ำ), 2.1 ข้อมูลโปรเจกต์และผู้พัฒนา, 2.2 สถาปัตยกรรมเทคนิค & การเปิดเผยเรื่อง AI, 2.3 Breakdown ด้าน Latency (ทำไมเกมถึงรู้สึก "ไวและสมจริง"), 2.4 Breakdown กลไกเกมเพลย์และ UI (จาก Press Kit Screenshots), 2) Instant Diegetic Audio Filler กลบ Latency ระหว่างรอ LLM (Impact: สูงมาก | Effort: ต่ำ), 2. Primary-Source Breakdown: *3AM Stories* (+18 more)

### Community 62 - "createBlobAdapter"
Cohesion: 0.56
Nodes (5): blobPathForRoom(), createBlobAdapter(), getRoomTtlMs(), isBlobUnavailableError(), markBlobDegraded()

### Community 63 - "health/route.ts"
Cohesion: 0.40
Nodes (3): alt, contentType, size

### Community 64 - "MultiplayerLobby"
Cohesion: 0.16
Nodes (18): handleCopyShare(), cleanNickname(), getSavedNickname(), MultiplayerLobby(), handleCopyCode(), handleCopyInviteLink(), handleCreateRoom(), handleForceStartClick() (+10 more)

### Community 65 - "SdkPlayground.tsx"
Cohesion: 0.10
Nodes (22): metadata, SdkPage(), buildEngineSnippet(), CUSTOM_THEME_OPTIONS, ENGINE_TABS, EngineTab, EventLogEntry, MOOD_OPTIONS (+14 more)

### Community 66 - "sessions/turn/route.ts"
Cohesion: 0.13
Nodes (33): mockedGenerateCustomEpisode, mockedGenerateNextTurn, mockedGenerateStoryRecap, maxDuration, OPTIONS(), POST(), OPTIONS(), POST() (+25 more)

### Community 67 - "registry.ts"
Cohesion: 0.13
Nodes (21): CustomEpisodeStudioProps, GeneratedPreview, handleOpenPanel(), StorySelectorProps, CustomEpisodeOptions, APARTMENT_904_BLUEPRINT, INITIAL_APARTMENT_WORLD_STATE, HIGHWAY_2AM_BLUEPRINT (+13 more)

### Community 68 - "guardApiRequest"
Cohesion: 0.16
Nodes (31): nextConfig, next, zod, ActionSchema, POST(), JoinRoomSchema, POST(), GET() (+23 more)

### Community 70 - "ink-engine.ts"
Cohesion: 0.29
Nodes (9): TieredStoryChoice, advanceInkStory(), createStoryInstance(), getCompiledStoryJson(), getCurrentInkChoices(), InkAdvanceResult, matchChoiceIndexFromText(), CLUBROOM_404_INK_SOURCE (+1 more)

### Community 71 - "pcm16ToWavBase64"
Cohesion: 0.22
Nodes (4): API_KEY, ASSETS, FORCE, RULES_PATH

### Community 72 - "stories/types.ts"
Cohesion: 0.08
Nodes (34): PlayQueueOptions, DirectorTurnOptions, assignPartySkills(), CASUAL_PARTY_SKILLS, detectForbiddenRuleBreak(), evaluateQuestGate(), extractForbiddenPhrases(), formatMechanicsPromptBlock() (+26 more)

### Community 73 - "Local F5-TTS-Thai / ThonburianTTS Server"
Cohesion: 0.20
Nodes (7): Story Cartridge Format (.ivoice.json), Structured Turn Events (events[]), Headless Plug-in Engine API (/api/v1/*), Local F5-TTS-Thai / ThonburianTTS Server, Local TTS Python Stack (f5-tts-th + FastAPI), Official Quest 4-Checkpoint Roadmap, Checkpoint 4 Kids Classroom Workshop & BYOK

### Community 74 - "Button"
Cohesion: 0.19
Nodes (20): Edit Log, PasscodePrompt(), handleSubmit(), SecretRoleReveal(), OverlayTab, resolveInitialOverlayTab(), StageNotesDrawer(), StageTranscriptEntry (+12 more)

### Community 75 - "Architecture & Core Modules"
Cohesion: 0.22
Nodes (9): 1. Frontend Stage & UI, 2. AI Game Master & Narrative Engine, 3. Built-in Episodes (`src/stories/registry.ts`), 5. Multiplayer, Persistence & API Surface, Architecture & Core Modules, Non-Obvious Rules & Pitfalls, Project iVoice — Project Context, Start Here (Knowledge Graph & Context Pointers) (+1 more)

### Community 76 - "StoryBlueprint Cartridge Schema"
Cohesion: 0.20
Nodes (8): Infected Tape / Werewolf Social Deduction Mode, StoryBlueprint Cartridge Schema, Story Registry (src/stories/registry.ts), Canonical AI_RULES Block, Five Canonical Story Themes, Custom Episode Studio & Sanitizer, Project iVoice, Procedural Endless Episode Generator

### Community 77 - "Rules — Single-PM + Sub-Agent Hybrid"
Cohesion: 0.29
Nodes (7): 1. แชทเดียวจบ (`PM` Single Chat), 2. การแตกงานคุม Context, 3. แนวคิดการทำงาน, 4. Verification Gate, 5. ข้อห้ามเด็ดขาด, 6. การติดตามงาน (Repo-First), Rules — Single-PM + Sub-Agent Hybrid

### Community 78 - "RoomError"
Cohesion: 0.47
Nodes (6): createRoom(), generatePublicPlayerId(), generateSecretPlayerId(), joinRoom(), randomRoomCode(), sanitizePlayerName()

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
Cohesion: 0.33
Nodes (6): Pointer เอกสารหลัก (Single Source of Truth), Project Status, ข้อจำกัดและข้อควรระวัง, คำสั่งตรวจที่มีอยู่จริง (`package.json`), งานค้าง / Next Action, ผล Baseline Check ล่าสุด (2026-12-16)

### Community 83 - "room-store.test.ts"
Cohesion: 0.13
Nodes (7): resetRoomStoreForTests(), RoomStorageAdapter, RoomStorageRecord, setRoomStorageAdapterForTests(), { mockBlobPut, mockBlobGet, mockBlobHead, mockBlobDel }, mockedGenerateNextTurn, MultiplayerRoom

### Community 84 - "GameState"
Cohesion: 0.48
Nodes (6): buildThinkingConfig(), cleanShowrunnerNote(), generateShowrunnerNote(), ShowrunnerNoteParams, withTimeout(), GameState

### Community 86 - "v1/tts/route.ts"
Cohesion: 0.33
Nodes (5): ALLOWED_VOICE_NAMES, maxDuration, V1TtsBodySchema, MoodTypeSchema, SpeakerIdSchema

### Community 87 - "GameOptionsPanel.tsx"
Cohesion: 0.13
Nodes (24): DEFAULT_KEY_BY_TAB, GameOptionsPanel(), rowClasses(), GameOptionsPanelProps, InlineStepper(), OPTIONS_TABS, OptionsTab, SETTING_INFO (+16 more)

### Community 89 - "Sub-Agent: `qa`"
Cohesion: 0.40
Nodes (4): Sub-Agent: `qa`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`

### Community 91 - "TypewriterSubtitle.tsx"
Cohesion: 0.52
Nodes (6): getReducedMotionServerSnapshot(), getReducedMotionSnapshot(), segmentThaiFallback(), segmentWords(), subscribeReducedMotion(), TypewriterSubtitle()

## Knowledge Gaps
- **37 isolated node(s):** `Room Store Adapter (In-Memory / KV)`, `VHS CaseTapeSummary Share Card`, `Health Endpoint & Structured Telemetry`, `Text Normalization & Language Selection`, `UI Skill Delivery Checklist` (+32 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 584 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `HorrorAudioEngine` connect `Audio Engine & TTS Types` to `Soundscape Audio Unit Tests`, `GameStage.tsx`, `stages.test.tsx`, `MultiplayerLobby.tsx`, `MultiplayerStage`, `createGameState`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `HorrorAudioEngine` (e.g. with `4. TTS Cascade & Spatial Audio` and `3. เทียบจุดต่อจุด: *3AM Stories* vs Project iVoice`) actually correct?**
  _`HorrorAudioEngine` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Room Store Adapter (In-Memory / KV)`, `VHS CaseTapeSummary Share Card`, `Health Endpoint & Structured Telemetry` to the rest of the system?**
  _37 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `rate-limit.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.13227513227513227 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `rate-limit.ts`, `AI Story Director Core`, `Soundscape Audio Unit Tests`, `Rubber Plantation Map Rules`, `Custom Episode Generator & Schema`, `tts.ts`, `stages.test.tsx`, `devDependencies`, `API Key Pool & Retry`, `ghost-bounty-combat.ts`, `MultiplayerLobby.tsx`, `ghost-bounty-combat.ts`, `room-store.ts`, `MultiplayerStage`, `CaseTapeSummary.tsx`, `sessions/turn/route.ts`, `registry.ts`, `stories/types.ts`, `room-store.test.ts`?**
  _High betweenness centrality (0.081) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `generateNextTurn()` (e.g. with `2. AI Game Master & Narrative Engine` and `routes.test.ts`) actually correct?**
  _`generateNextTurn()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `Audio Engine & TTS Types` be split into smaller, more focused modules?**
  _Cohesion score 0.061419753086419754 - nodes in this community are weakly interconnected._