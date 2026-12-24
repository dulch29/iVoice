# Graph Report - iVoice  (2026-12-24)

## Corpus Check
- 188 files · ~199,252 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 3, .example 1, .webmanifest 1)

## Summary
- 1911 nodes · 4859 edges · 98 communities (89 shown, 9 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 195 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c8df233c`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- rate-limit.ts
- stories/types.ts
- room-store.ts
- HorrorAudioEngine
- AI Story Director Core
- Soundscape Audio Unit Tests
- สตอรี่บอร์ด: หมอผีล่าค่าหัว คืนลอยกระทงผีดุ
- Rubber Plantation Map Rules
- GameStage.tsx
- Custom Episode Generator & Schema
- pvp-engine.ts
- tts.ts
- Local GPU TTS FastAPI Server
- clubroom-404.ts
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
- bot-simulator.ts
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
- multiplayer/types.ts
- Planning & Task Breakdown Skill
- Menu School Horror Backdrop
- Capsized Canal Boat Scene Art
- Floor 2 Widow Scene Art
- layout.tsx
- ElevenLabs Sound Effects Skill
- ElevenLabs CLI & SDK Setup
- 4. Architecture Mapping กับโค้ด iVoice ปัจจุบัน
- Muddy Riverbank Scene Art
- coverage.spec.ts
- stories/types.ts
- thai-tts-normalize.ts
- MultiplayerStage
- CaseTapeSummary.tsx
- createGameState
- SdkPlayground.tsx
- health/route.ts
- MultiplayerLobby
- SdkPlayground
- sessions/turn/route.ts
- registry.ts
- guardApiRequest
- PITCH_SCRIPT_90S.md
- ink-engine.ts
- ref_node_path
- game-mechanics.ts
- director.test.ts
- Button
- soundscape.ts
- StoryBlueprint Cartridge Schema
- Rules — Single-PM + Sub-Agent Hybrid
- protocol.ts
- WaveformVisualizer.tsx
- Sub-Agent: `developer`
- Sub-Agent: `researcher`
- Project Status
- cast-pvp-rules.test.ts
- GameState
- iVoice — Implementation Plan (ฉบับพัฒนาต่อจากฟีดแบ็กบอส)
- SpeakerId
- Rules.md
- Sub-Agent: `qa`
- .startRainBed
- ui-primitives.test.tsx
- ไอเดียเกม iVoice (เวอร์ชันใหม่)
- buildRubberPlantationDemoTurn
- vitest
- Phase 2 — Multiplayer Zone-Grouped Room Store & Cast Lobby UI
- Project iVoice — Project Context
- 3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน)

## God Nodes (most connected - your core abstractions)
1. `HorrorAudioEngine` - 78 edges
2. `generateNextTurn()` - 55 edges
3. `GameStage()` - 47 edges
4. `MultiplayerStage()` - 41 edges
5. `StartScreen()` - 38 edges
6. `Button` - 37 edges
7. `vitest` - 36 edges
8. `StoryBlueprint` - 34 edges
9. `MultiplayerLobby()` - 33 edges
10. `guardApiRequest()` - 33 edges

## Surprising Connections (you probably didn't know these)
- `Feature 1: Instant Diegetic Audio Filler (`<100ms` Feedback)` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/superpowers/specs/2026-12-16-improv-voice-immersion-spec.md → src/lib/audio/soundscape.ts
- `Feature 3: Player Voice Echo (RAM-Only Replay ผ่าน Horror DSP)` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/superpowers/specs/2026-12-16-improv-voice-immersion-spec.md → src/lib/audio/soundscape.ts
- `Task 2.3: Lean Audio-First UI & Instant SFX` --references--> `PlayableCastMember`  [INFERRED]
  docs/IVOICE_DEV_PLAN.md → src/stories/types.ts
- `2. AI Game Master & Narrative Engine` --references--> `generateNextTurn()`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/ai/director.ts
- `5) Streaming Segment-0 Pipeline ลด Time-to-First-Audio (Impact: สูง | Effort: กลาง–สูง)` --references--> `prewarmFirstSegmentTts()`  [INFERRED]
  docs/research/3am-stories-deep-research.md → src/lib/ai/tts.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **ElevenLabs Real-Time Streaming Architecture** — agent_skills_text_to_speech_skill_eleven_v4_turbo, agent_skills_text_to_speech_skill_eleven_flash_v2_5, agent_skills_text_to_speech_references_streaming_dialogue_ws, agent_skills_text_to_speech_references_streaming_stream_input_ws [EXTRACTED 1.00]
- **iVoice Voice-First Narrative & Spatial Audio Pipeline** — agent_rules_ivoice_ai_game_master, agent_rules_ivoice_eleven_v3_tts, agent_rules_ivoice_spatial_soundscape, agent_rules_ivoice_voice_first_stage [EXTRACTED 1.00]
- **Paimon Companion & Realtime Map Vertical Slice** — docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_paimon_companion, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_dual_display_modes, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_scenemap_delta, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_rubber_plantation [EXTRACTED 1.00]
- **Anti-Slop & Intentional Visual Design Principles** — agent_skills_antislop_ui_skill_color_restraint, agent_skills_antislop_ui_skill_purposeful_decoration, agent_skills_frontend_design_skill_subject_grounding, agent_skills_frontend_design_skill_restraint_and_copy [INFERRED 0.85]
- **Co-op Asymmetric Drama & Latency Masking Loop** — tasks_plan_phase3_multiplayer_coop_room_architecture, tasks_plan_phase4_game_feel_turn_processing_beat, tasks_plan_phase4_game_feel_secret_whisper, docs_claude_brainstorm_brief_asymmetric_audio [INFERRED 0.85]
- **Bounded Sandbox Narrative Contract** — docs_story_design_rules_bounded_sandbox, docs_story_design_rules_anti_godmoding, docs_story_authoring_truth_sheet, docs_superpowers_specs_2026_12_11_ivoice_gameplay_overhaul_design_two_frame_engine [INFERRED 0.95]

## Communities (98 total, 9 thin omitted)

### Community 0 - "rate-limit.ts"
Cohesion: 0.13
Nodes (18): transcribeSpeechMock, checkPasscodeGate(), checkRateLimit(), decodeHeaderValue(), enforceBucketCap(), extractPluginApiKey(), getClientIp(), getRightmostHeaderHop() (+10 more)

### Community 1 - "stories/types.ts"
Cohesion: 0.24
Nodes (14): Task 1.2: ขยาย [src/lib/story/scene-map.ts](../src/lib/story/scene-map.ts) + Unit Tests, applyMapDelta(), armTrap(), cloneSceneMap(), disarmTrapWithItem(), ensureEdge(), getSpottedItemsAtNode(), hasEdge() (+6 more)

### Community 2 - "room-store.ts"
Cohesion: 0.05
Nodes (68): extractPlayerId(), GET(), POST(), ROOM_POLL_HEADERS, RoomControlSchema, handleStartGame(), applyStartRoom(), assignSecretRoles() (+60 more)

### Community 3 - "HorrorAudioEngine"
Cohesion: 0.24
Nodes (3): HorrorAudioEngine, AmbientProfile, SfxCue

### Community 4 - "AI Story Director Core"
Cohesion: 0.09
Nodes (38): PlayQueueOptions, applyWorldStateUpdate(), buildDirectorSystemPrompt(), buildPrematureEndingInterruption(), buildThinkingConfig(), callLocalOpenAiCompatible(), CAR_ONLY_SFX, ChoiceTierSchema (+30 more)

### Community 5 - "Soundscape Audio Unit Tests"
Cohesion: 0.06
Nodes (17): AudioContextStub, makeAudioBuffer(), MockAnalyserNode, MockAudioBuffer, MockAudioBufferSourceNode, MockAudioContext, MockAudioNode, MockAudioParam (+9 more)

### Community 6 - "สตอรี่บอร์ด: หมอผีล่าค่าหัว คืนลอยกระทงผีดุ"
Cohesion: 0.05
Nodes (41): 10. ลำดับการทำ, 11. ตัวเลขที่ต้องเช็กตอนเทส, 12. ความเสี่ยง, 1. ภาพรวม, 2.1 ของติดตัว (ทุกคนพกเหมือนกัน), 2.2 สายถนัด (เลือกตอนเริ่ม คนละ 1 สาย ซ้ำกันได้), 2.3 พลังหมอผี, 2. หมอผี (+33 more)

### Community 7 - "Rubber Plantation Map Rules"
Cohesion: 0.08
Nodes (36): addZone(), applyRubberSceneRules(), BEDROOM_NODE, BOAT_ENDING_IDS, CANAL_RETURN_NODE, capPaimonLine(), cleanRubberText(), DANGER_ZONES (+28 more)

### Community 8 - "GameStage.tsx"
Cohesion: 0.09
Nodes (39): Home(), countKeyCluesFound(), GameStage(), handleBackToMenu(), WakeLockSentinelLike, clearMultiplayerSession(), MultiplayerStage(), handleLeaveRoom() (+31 more)

### Community 9 - "Custom Episode Generator & Schema"
Cohesion: 0.06
Nodes (63): buildDefaultCompanionMode(), buildDefaultSceneMap(), buildFallbackCustomBlueprint(), buildGeneratorPrompt(), buildResearchThinkingConfig(), buildThinkingConfig(), callLocalOpenAiEpisodeGenerator(), CAR_ONLY_SFX (+55 more)

### Community 10 - "pvp-engine.ts"
Cohesion: 0.09
Nodes (29): Task 1.5: สร้าง `src/lib/story/pvp-engine.ts` + Unit Tests, 2.1 Trap & Clash Schema, 2.2 PvP Trigger & Blind Action (15 วินาที), 2.3 3-Way Counter-Play Matrix, 2. PvP Counter-Play & Trap Rules (`0 Token` Rule Engine), PvpClashBarProps, BEATS, checkPvpAction() (+21 more)

### Community 11 - "tts.ts"
Cohesion: 0.09
Nodes (43): isRateLimitError(), buildEffectiveDeliveryNote(), buildOpenAiInstructions(), callElevenLabsTts(), ELEVENLABS_COMPANION_STABILITY_BY_MOOD, ELEVENLABS_STABILITY_BY_MOOD, escapeXml(), extractActingCues() (+35 more)

### Community 12 - "Local GPU TTS FastAPI Server"
Cohesion: 0.06
Nodes (10): _get_device(), health(), _load_tts_engine(), _resolve_reference(), synthesize(), _synthesize_sync(), SynthesizeRequest, OmniVoiceServer (+2 more)

### Community 13 - "clubroom-404.ts"
Cohesion: 0.16
Nodes (10): makeRoom(), makeTurn(), makeRoom(), makeTurn(), CLUBROOM_404_BLUEPRINT, createInitialGameState(), INITIAL_CLUBROOM_WORLD_STATE, MockPlayer (+2 more)

### Community 14 - "devDependencies"
Cohesion: 0.10
Nodes (27): eslintConfig, devDependencies, eslint@^9, eslint-config-next@16.4.6, jsdom@^31.0.1, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, @testing-library/jest-dom@^6.9.1 (+19 more)

### Community 15 - "API Key Pool & Retry"
Cohesion: 0.20
Nodes (19): BYOK_GEMINI_HEADER, byokGeminiStorage, DEFAULT_FALLBACK_LLM_MODELS, getByokGeminiKey(), getOrderedGeminiKeys(), getOrderedGeminiLlmModels(), isAuthError(), isModelUnavailableError() (+11 more)

### Community 16 - "StartScreen.tsx"
Cohesion: 0.09
Nodes (40): EndingsProgress(), handleResumeGame(), BUILTIN_SUMMARIES, getSelectedStoryServerSnapshot(), getSelectedStorySnapshot(), MenuPanel, notifySelectedStoryListeners(), PANEL_TITLES (+32 more)

### Community 17 - "recap-generator.ts"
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
Cohesion: 0.10
Nodes (18): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @elevenlabs/elevenlabs-js@^2.84.0, lucide-react@^1.85.0, msedge-tts@^2.1.1, next@16.4.6, react@19.3.0 (+10 more)

### Community 23 - "ghost-bounty-combat.ts"
Cohesion: 0.20
Nodes (16): resolveEndingTier(), buildDemoStoryRecap(), buildFallbackMvpTag(), buildRecapPrompt(), buildRecapThinkingConfig(), cleanSnippet(), formatRecapShareText(), GeminiRecapPayloadSchema (+8 more)

### Community 24 - "MultiplayerLobby.tsx"
Cohesion: 0.14
Nodes (20): class-variance-authority, lucide-react, react, CustomEpisodeStudio(), DURATION_OPTIONS, STARTER_IDEA_CHIPS, THEME_OPTIONS, BOT_ARCHETYPE_LABELS (+12 more)

### Community 25 - "bot-simulator.ts"
Cohesion: 0.13
Nodes (23): advanceBotCastMembers(), AdvanceBotsInput, AdvanceBotsResult, BotEvent, BotEventKind, BotWorld, CastCondition, decide() (+15 more)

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
Cohesion: 0.12
Nodes (18): StageActionBarProps, {
  mockGenerateContent,
  mockAfter,
  mockBlobGet,
  mockBlobPut,
  mockEdgeToStream,
}, blobPathForKey(), CachedTtsAudio, CacheLayer, getCachedTtsAudio(), globalForTtsCache, isTtsBlobCacheEnabled() (+10 more)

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
Cohesion: 0.14
Nodes (20): byokElevenLabsStorage, ElevenLabsPoolHealth, getAvailableElevenLabsKeys(), getByokElevenLabsKey(), keyCooldowns, markElevenLabsKeyCooldown(), resetElevenLabsKeysForTests(), sanitizeByokKey() (+12 more)

### Community 43 - "multiplayer/types.ts"
Cohesion: 0.17
Nodes (15): CaseTapePlayer, CaseTapeSummaryProps, CaseTapeTrustItem, normalizeClue(), formatCompactLocation(), StageHeaderProps, StoryRecap, ActionTimelineEntry (+7 more)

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

### Community 51 - "4. Architecture Mapping กับโค้ด iVoice ปัจจุบัน"
Cohesion: 0.10
Nodes (26): Phase 1 — Core Types & Zero-Token Rule Engines (Pure TS + Unit Tests), Phase 1 Verification Gate, Task 1.1: เพิ่ม Types ใน [src/stories/types.ts](../src/stories/types.ts), Task 1.3: Anti-God-Modding Layer 1 ใน [src/lib/story/action-normalizer.ts](../src/lib/story/action-normalizer.ts) + Unit Tests, Task 1.4: สร้าง `src/lib/story/bot-simulator.ts` + Unit Tests, 1.1 TypeScript Schema (`src/stories/types.ts`), 1.2 กฎตัดสินใจของ Zero-LLM Bot (`src/lib/story/bot-simulator.ts` · `0 Token`), 1.3 Spotlight Filter & Disconnect Takeover (+18 more)

### Community 52 - "Muddy Riverbank Scene Art"
Cohesion: 0.60
Nodes (5): Lit Flashlight on Muddy Riverbank, Misty Nocturnal Rubber Plantation, Riverbank Scene (Rubber House), Tapped Rubber Trees with Latex Cups, Dark Muddy Riverbank and Water Edge

### Community 53 - "coverage.spec.ts"
Cohesion: 0.14
Nodes (8): @playwright/test@^1.65.2, @playwright/test, buildSilentWavBase64(), MockSpeechRecognition, RecInstance, SILENT_WAV_BASE64, SILENT_WAV_BUFFER, stubAudioAndTts()

### Community 54 - "stories/types.ts"
Cohesion: 0.10
Nodes (24): getTileColors(), KIND_LABELS, MinimalMinimapProps, NPC_ARCHETYPE_LABELS, TRAP_KIND_LABELS, truncateLabel(), StageNotesDrawerProps, CustomEpisodeOptions (+16 more)

### Community 55 - "thai-tts-normalize.ts"
Cohesion: 0.27
Nodes (16): ElevenLabsKeyProbe, GET(), LiveProbeResult, runLiveProbe(), getAllElevenLabsKeys(), getElevenLabsKeyCount(), getElevenLabsPoolHealth(), getAllGeminiKeys() (+8 more)

### Community 56 - "MultiplayerStage"
Cohesion: 0.12
Nodes (17): arrayBufferToBase64(), blobToBase64(), isInteractiveTarget(), isMediaRecorderSupported(), isSpeechRecognitionSupported(), isVoiceInputSupported(), MIC_ECHO_GUARD_MS, pickRecorderMimeType() (+9 more)

### Community 57 - "CaseTapeSummary.tsx"
Cohesion: 0.18
Nodes (14): ALLOWED_ELEVENLABS_TAGS, digitsToThaiSequence(), EARLY_HOURS_THAI, formatThaiClock(), isTinyOrphanChunk(), NIGHT_HOURS_THAI, normalizeThaiForTts(), NormalizeThaiOptions (+6 more)

### Community 59 - "createGameState"
Cohesion: 0.08
Nodes (24): 1. Executive Summary (ข้อค้นพบสำคัญที่สุด), 1) Player Voice Echo / Replay ใน Browser Memory (Impact: สูงมาก | Effort: ต่ำ), 2.1 ข้อมูลโปรเจกต์และผู้พัฒนา, 2.2 สถาปัตยกรรมเทคนิค & การเปิดเผยเรื่อง AI, 2.3 Breakdown ด้าน Latency (ทำไมเกมถึงรู้สึก "ไวและสมจริง"), 2.4 Breakdown กลไกเกมเพลย์และ UI (จาก Press Kit Screenshots), 2) Instant Diegetic Audio Filler กลบ Latency ระหว่างรอ LLM (Impact: สูงมาก | Effort: ต่ำ), 2. Primary-Source Breakdown: *3AM Stories* (+16 more)

### Community 62 - "SdkPlayground.tsx"
Cohesion: 0.12
Nodes (19): handleCopyShare(), handleCopyCode(), handleCopyInviteLink(), handleCopyShare(), handleSubmit(), CUSTOM_THEME_OPTIONS, ENGINE_TABS, EngineTab (+11 more)

### Community 63 - "health/route.ts"
Cohesion: 0.40
Nodes (3): alt, contentType, size

### Community 64 - "MultiplayerLobby"
Cohesion: 0.18
Nodes (20): CaseTapeSummary(), handleGenerateRecap(), handleGenerate(), cleanNickname(), getSavedNickname(), MultiplayerLobby(), handleCreateRoom(), handleForceStartClick() (+12 more)

### Community 65 - "SdkPlayground"
Cohesion: 0.23
Nodes (9): metadata, SdkPage(), buildEngineSnippet(), SdkPlayground(), handleCopySnippet(), handleImportCartridge(), handlePlaySegmentVoice(), handleSendTurn() (+1 more)

### Community 66 - "sessions/turn/route.ts"
Cohesion: 0.20
Nodes (24): mockedGenerateCustomEpisode, mockedGenerateNextTurn, mockedGenerateStoryRecap, maxDuration, OPTIONS(), POST(), maxDuration, OPTIONS() (+16 more)

### Community 67 - "registry.ts"
Cohesion: 0.14
Nodes (20): CustomEpisodeStudioProps, GeneratedPreview, MultiplayerLobbyProps, StartScreenProps, ShowrunnerNoteParams, MultiplayerRoom, RoomPublicView, SavedRun (+12 more)

### Community 68 - "guardApiRequest"
Cohesion: 0.08
Nodes (51): nextConfig, next, zod, ActionSchema, maxDuration, POST(), JoinRoomSchema, POST() (+43 more)

### Community 70 - "ink-engine.ts"
Cohesion: 0.29
Nodes (9): TieredStoryChoice, advanceInkStory(), createStoryInstance(), getCompiledStoryJson(), getCurrentInkChoices(), InkAdvanceResult, matchChoiceIndexFromText(), CLUBROOM_404_INK_SOURCE (+1 more)

### Community 71 - "ref_node_path"
Cohesion: 0.12
Nodes (11): inkjs@^2.4.0, inkjs, API_KEY, ASSETS, FORCE, compiler, fileContent, inkTsPath (+3 more)

### Community 72 - "game-mechanics.ts"
Cohesion: 0.17
Nodes (14): CASUAL_PARTY_SKILLS, detectForbiddenRuleBreak(), extractForbiddenPhrases(), HORROR_PARTY_SKILLS, HORROR_THEMES, INDOOR_ONLY_SFX, isNegatedInAction(), isProhibitionRule() (+6 more)

### Community 73 - "director.test.ts"
Cohesion: 0.13
Nodes (15): Task 3.1: อัปเกรด [src/lib/ai/director.ts](../src/lib/ai/director.ts), Layer 4: Post-LLM State Guard (ตรวจผลหลัง AI ตอบ), buildFallbackClimaxCrisis(), buildForcedTimeoutSegment(), buildPacingDirective(), shuffleAndStripChoiceTiers(), generateContentMock, generateContentStreamMock (+7 more)

### Community 74 - "Button"
Cohesion: 0.09
Nodes (44): Edit Log, DEFAULT_KEY_BY_TAB, GameOptionsPanel(), rowClasses(), GameOptionsPanelProps, InlineStepper(), OPTIONS_TABS, OptionsTab (+36 more)

### Community 75 - "soundscape.ts"
Cohesion: 0.13
Nodes (16): 1. Frontend Stage & UI, 2. AI Game Master & Narrative Engine, 3. Built-in Episodes (`src/stories/registry.ts`), 4. TTS Cascade & Spatial Audio, 5. Multiplayer, Persistence & API Surface, Architecture & Core Modules, 3. เทียบจุดต่อจุด: *3AM Stories* vs Project iVoice, TtsRequest (+8 more)

### Community 76 - "StoryBlueprint Cartridge Schema"
Cohesion: 0.07
Nodes (22): Infected Tape / Werewolf Social Deduction Mode, Story Cartridge Format (.ivoice.json), Structured Turn Events (events[]), Headless Plug-in Engine API (/api/v1/*), StoryBlueprint Cartridge Schema, Story Registry (src/stories/registry.ts), Canonical AI_RULES Block, Five Canonical Story Themes (+14 more)

### Community 77 - "Rules — Single-PM + Sub-Agent Hybrid"
Cohesion: 0.29
Nodes (7): 1. แชทเดียวจบ (`PM` Single Chat), 2. การแตกงานคุม Context, 3. แนวคิดการทำงาน, 4. Verification Gate, 5. ข้อห้ามเด็ดขาด, 6. การติดตามงาน (Repo-First), Rules — Single-PM + Sub-Agent Hybrid

### Community 78 - "protocol.ts"
Cohesion: 0.17
Nodes (17): OPTIONS(), POST(), StartSessionSchema, handleExportCartridge(), handleExportCartridge(), applyHostContextToState(), CartridgeEnvelopeSchema, extractSdkGameEvents() (+9 more)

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

### Community 83 - "cast-pvp-rules.test.ts"
Cohesion: 0.18
Nodes (14): capActionLength(), classifyPvpStance(), defaultStanceFor(), escapeTagValue(), formatPlayerAttemptTag(), MAX_ACTION_LENGTH, normalizePlayerIntent(), normalizeVoiceActionText() (+6 more)

### Community 84 - "GameState"
Cohesion: 0.43
Nodes (6): @google/genai@^3.6.1, @google/genai, buildThinkingConfig(), cleanShowrunnerNote(), generateShowrunnerNote(), withTimeout()

### Community 86 - "iVoice — Implementation Plan (ฉบับพัฒนาต่อจากฟีดแบ็กบอส)"
Cohesion: 0.15
Nodes (13): Definition of Done (เกณฑ์จบรอบ), iVoice — Implementation Plan (ฉบับพัฒนาต่อจากฟีดแบ็กบอส), Phase 3 — 2-Tier Director, Iron Verdict Guard & Hybrid TTS, Phase 3 Verification Gate, Phase 4 — Pilot Cast-Based Story & E2E Verification, Pre-Dev Checklist (ต้องเช็กก่อนเริ่ม Phase 1), Step 0 — Shared Contract (ทำก่อน ~30 นาทีแล้ว merge เข้า `master`), Task 3.2: Hybrid TTS & Static Pre-Cache ใน [src/lib/ai/tts.ts](../src/lib/ai/tts.ts) (+5 more)

### Community 89 - "Sub-Agent: `qa`"
Cohesion: 0.40
Nodes (4): Sub-Agent: `qa`, ขั้นตอนทำงาน, ข้อห้าม, รูปแบบรายงานกลับ `PM`

### Community 91 - "ui-primitives.test.tsx"
Cohesion: 0.14
Nodes (16): @testing-library/jest-dom, @testing-library/react, PVP_ACTION_MAX_LENGTH, PvpClashBar(), STANCE_LABELS, STANCE_OPTIONS, makeCast(), makeLobbyRoom() (+8 more)

### Community 92 - "ไอเดียเกม iVoice (เวอร์ชันใหม่)"
Cohesion: 0.20
Nodes (10): 1. iVoice คือเกมอะไร, 2. ทำไมมันถึงสนุก, 3. ระบบตัวละคร (เขียนเรื่องเดียว เล่นได้ทั้งคนเดียวและกับเพื่อน), 3 แบบหลักที่ทำให้เกมสนุกขึ้น, 4. ระบบตัวละครเสริมในเรื่อง (NPC), 5. จังหวะการเล่น & โหมด PvP, 6. ตัวอย่างการเล่น 1 รอบ (15 นาที · เรื่อง 4 ตัว: เพื่อน 3 คน + บอท 1 ตัว), 7. การคุมค่าใช้จ่าย AI และเสียงไม่ให้บาน (+2 more)

### Community 93 - "buildRubberPlantationDemoTurn"
Cohesion: 0.27
Nodes (10): buildGenericDemoTurn(), buildRubberPlantationDemoTurn(), buildSafeEndingSummary(), computeBeatFromMinutesLeft(), formatClockForBlueprint(), parseClockMinutes(), pickTimeoutEnding(), runDemoFallback() (+2 more)

### Community 94 - "vitest"
Cohesion: 0.31
Nodes (6): vitest@^4.1.12, vitest, applyTurnToGameState(), clamp(), truncate(), HistoryEntry

### Community 95 - "Phase 2 — Multiplayer Zone-Grouped Room Store & Cast Lobby UI"
Cohesion: 0.40
Nodes (5): Phase 2 — Multiplayer Zone-Grouped Room Store & Cast Lobby UI, Phase 2 Verification Gate, Task 2.1: อัปเกรด [src/lib/multiplayer/types.ts](../src/lib/multiplayer/types.ts) & [src/lib/multiplayer/room-store.ts](../src/lib/multiplayer/room-store.ts), Task 2.2: Room API Routes (`src/app/api/rooms/...`), Task 2.3: Lean Audio-First UI & Instant SFX

### Community 96 - "Project iVoice — Project Context"
Cohesion: 0.50
Nodes (4): Non-Obvious Rules & Pitfalls, Project iVoice — Project Context, Start Here (Knowledge Graph & Context Pointers), Verification Commands

### Community 97 - "3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน)"
Cohesion: 0.50
Nodes (4): 3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน), Feature 1: Instant Diegetic Audio Filler (`<100ms` Feedback), Feature 2: Optional "Voice-First / Dead Air Pressure" Mode, Feature 3: Player Voice Echo (RAM-Only Replay ผ่าน Horror DSP)

## Knowledge Gaps
- **37 isolated node(s):** `Room Store Adapter (In-Memory / KV)`, `VHS CaseTapeSummary Share Card`, `Health Endpoint & Structured Telemetry`, `Text Normalization & Language Selection`, `UI Skill Delivery Checklist` (+32 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 647 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `rate-limit.ts`, `stories/types.ts`, `room-store.ts`, `AI Story Director Core`, `Soundscape Audio Unit Tests`, `Rubber Plantation Map Rules`, `GameStage.tsx`, `Custom Episode Generator & Schema`, `tts.ts`, `clubroom-404.ts`, `devDependencies`, `API Key Pool & Retry`, `ghost-bounty-combat.ts`, `bot-simulator.ts`, `MultiplayerLobby.tsx`, `ghost-bounty-combat.ts`, `room-store.ts`, `MultiplayerStage`, `CaseTapeSummary.tsx`, `sessions/turn/route.ts`, `registry.ts`, `guardApiRequest`, `ref_node_path`, `director.test.ts`, `protocol.ts`, `cast-pvp-rules.test.ts`, `ui-primitives.test.tsx`?**
  _High betweenness centrality (0.095) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `HorrorAudioEngine` (e.g. with `4. TTS Cascade & Spatial Audio` and `3. เทียบจุดต่อจุด: *3AM Stories* vs Project iVoice`) actually correct?**
  _`HorrorAudioEngine` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Room Store Adapter (In-Memory / KV)`, `VHS CaseTapeSummary Share Card`, `Health Endpoint & Structured Telemetry` to the rest of the system?**
  _37 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `rate-limit.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.13043478260869565 - nodes in this community are weakly interconnected._
- **Why does `HorrorAudioEngine` connect `HorrorAudioEngine` to `3. Feature Specs (Phase 1 — Core Loop Upgrade ทุกตอน)`, `.startRainBed`, `Soundscape Audio Unit Tests`, `GameStage.tsx`, `soundscape.ts`, `.enterMenuMode`, `SpeakerId`, `MultiplayerLobby.tsx`, `MultiplayerStage`?**
  _High betweenness centrality (0.084) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `generateNextTurn()` (e.g. with `2. AI Game Master & Narrative Engine` and `routes.test.ts`) actually correct?**
  _`generateNextTurn()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `room-store.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05412371134020619 - nodes in this community are weakly interconnected._