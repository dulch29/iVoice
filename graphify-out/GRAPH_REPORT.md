# Graph Report - iVoice  (2026-12-14)

## Corpus Check
- 145 files · ~133,838 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: .example 1, (none) 1, .ico 1)

## Summary
- 1290 nodes · 3305 edges · 70 communities (64 shown, 6 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 107 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `69d4fd7a`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Next.js API Routes & Auth
- stories/types.ts
- [code]/route.ts
- Audio Engine & TTS Types
- AI Story Director Core
- Soundscape Audio Unit Tests
- StartScreen.tsx
- Rubber Plantation Map Rules
- Solo & Multiplayer Stage Containers
- Custom Episode Generator & Schema
- Core Architecture & SDK Docs
- Multi-Provider TTS Cascade
- Local GPU TTS FastAPI Server
- options.ts
- DevDependencies & Test Tooling
- API Key Pool & Retry
- Start Screen & Local Progress
- TTS Cache & Provider Tests
- TypeScript Compiler Config
- Opening Voice Batch Generator
- ElevenLabs TTS Acting & Streaming
- Anti-Slop UI Design Rules
- Runtime Package Dependencies
- Thai TTS Text Normalizer
- SdkPlayground.tsx
- Voice Input & Action Normalizer
- Latex Shed Scene Backdrop
- Project Rules & Agent Setup
- SFX Generator & Vitest Config
- NPM Build & Test Scripts
- Apartment 904 Scene Backdrop
- Vault B2 Scene Backdrop
- Floor 2 Bedroom Scene Art
- Health Check & Provider Status
- Paimon & Realtime Map Specs
- Ink Story Smoke Runner
- House Back Exterior Scene Art
- House Front Exterior Scene Art
- Highway 2AM Scene Backdrop
- Canal Boat Scene Art
- Floor 1 Shrine Scene Art
- Riverbank Clear Scene Art
- multiplayer/types.ts
- StageActionBar.tsx
- Planning & Task Breakdown Skill
- Menu School Horror Backdrop
- Capsized Canal Boat Scene Art
- Floor 2 Widow Scene Art
- Root Layout & Typography
- ElevenLabs Sound Effects Skill
- ElevenLabs CLI & SDK Setup
- ESLint Next.js Configuration
- Muddy Riverbank Scene Art
- Audio Waveform Visualizer
- StoryBlueprint
- CustomEpisodeStudio.tsx
- react
- Gemini PCM-to-WAV Audio Helper
- state.ts
- phase1-qa.test.tsx
- room-store.ts
- room-store.test.ts
- getStorageAdapter
- Architecture & Core Modules
- getRoomTtlMs
- createRedisAdapter
- PITCH_SCRIPT_90S.md

## God Nodes (most connected - your core abstractions)
1. `HorrorAudioEngine` - 72 edges
2. `generateNextTurn()` - 48 edges
3. `GameStage()` - 44 edges
4. `MultiplayerStage()` - 37 edges
5. `Button` - 33 edges
6. `StoryBlueprint` - 28 edges
7. `vitest` - 27 edges
8. `MultiplayerLobby()` - 26 edges
9. `react` - 25 edges
10. `StartScreen()` - 25 edges

## Surprising Connections (you probably didn't know these)
- `2. AI Game Master & Narrative Engine` --references--> `generateNextTurn()`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/ai/director.ts
- `4. TTS Cascade & Spatial Audio` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/audio/soundscape.ts
- `4. TTS Cascade & Spatial Audio` --references--> `VoiceDspProfile`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/stories/types.ts
- `Procedural Endless Episode Generator` --semantically_similar_to--> `Custom Episode Studio & Sanitizer`  [INFERRED] [semantically similar]
  tasks/tasks-you.md → docs/superpowers/specs/2026-12-11-ivoice-gameplay-overhaul-design.md
- `TurnProcessingBeat Story-Agnostic Waiting State` --semantically_similar_to--> `Anti-Boredom & Latency Masking`  [INFERRED] [semantically similar]
  tasks/plan-phase4-game-feel.md → docs/CLAUDE_BRAINSTORM_BRIEF.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **ElevenLabs Real-Time Streaming Architecture** — agent_skills_text_to_speech_skill_eleven_v4_turbo, agent_skills_text_to_speech_skill_eleven_flash_v2_5, agent_skills_text_to_speech_references_streaming_dialogue_ws, agent_skills_text_to_speech_references_streaming_stream_input_ws [EXTRACTED 1.00]
- **iVoice Voice-First Narrative & Spatial Audio Pipeline** — agent_rules_ivoice_ai_game_master, agent_rules_ivoice_eleven_v3_tts, agent_rules_ivoice_spatial_soundscape, agent_rules_ivoice_voice_first_stage [EXTRACTED 1.00]
- **Paimon Companion & Realtime Map Vertical Slice** — docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_paimon_companion, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_dual_display_modes, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_scenemap_delta, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_rubber_plantation [EXTRACTED 1.00]
- **Anti-Slop & Intentional Visual Design Principles** — agent_skills_antislop_ui_skill_color_restraint, agent_skills_antislop_ui_skill_purposeful_decoration, agent_skills_frontend_design_skill_subject_grounding, agent_skills_frontend_design_skill_restraint_and_copy [INFERRED 0.85]
- **Co-op Asymmetric Drama & Latency Masking Loop** — tasks_plan_phase3_multiplayer_coop_room_architecture, tasks_plan_phase4_game_feel_turn_processing_beat, tasks_plan_phase4_game_feel_secret_whisper, docs_claude_brainstorm_brief_asymmetric_audio [INFERRED 0.85]
- **Bounded Sandbox Narrative Contract** — docs_story_design_rules_bounded_sandbox, docs_story_design_rules_anti_godmoding, docs_story_authoring_truth_sheet, docs_superpowers_specs_2026_12_11_ivoice_gameplay_overhaul_design_two_frame_engine [INFERRED 0.95]

## Communities (70 total, 6 thin omitted)

### Community 0 - "Next.js API Routes & Auth"
Cohesion: 0.06
Nodes (79): nextConfig, next, zod, ActionSchema, maxDuration, POST(), JoinRoomSchema, POST() (+71 more)

### Community 1 - "stories/types.ts"
Cohesion: 0.09
Nodes (26): MinimalMinimapProps, PlayQueueOptions, applyMapDelta(), ensureEdge(), hasEdge(), MAX_SCENE_MAP_NODES, normalizeName(), RING1_OFFSETS (+18 more)

### Community 2 - "[code]/route.ts"
Cohesion: 0.21
Nodes (20): extractPlayerId(), maxDuration, POST(), ROOM_POLL_HEADERS, RoomControlSchema, assignSecretRoles(), castSuspectVote(), formatCombinedMultiplayerInput() (+12 more)

### Community 3 - "Audio Engine & TTS Types"
Cohesion: 0.07
Nodes (16): 4. TTS Cascade & Spatial Audio, TtsRequest, ActiveSfxEntry, applyLoopEdgeCrossfade(), CrossfadeLoopHandle, HorrorAudioEngine, scheduleCycle(), makeSoftClipCurve() (+8 more)

### Community 4 - "AI Story Director Core"
Cohesion: 0.10
Nodes (41): applyWorldStateUpdate(), buildDirectorSystemPrompt(), buildFallbackClimaxCrisis(), buildForcedTimeoutSegment(), buildGenericDemoTurn(), buildPacingDirective(), buildPrematureEndingInterruption(), buildRubberPlantationDemoTurn() (+33 more)

### Community 5 - "Soundscape Audio Unit Tests"
Cohesion: 0.06
Nodes (17): AudioContextStub, makeAudioBuffer(), MockAnalyserNode, MockAudioBuffer, MockAudioBufferSourceNode, MockAudioContext, MockAudioNode, MockAudioParam (+9 more)

### Community 6 - "StartScreen.tsx"
Cohesion: 0.13
Nodes (28): lucide-react, resolveEndingTier(), BUILTIN_SUMMARIES, MultiplayerLobbyProps, PasscodePrompt(), VisualModeToggle(), handleSelect(), BUILTIN_SUMMARIES (+20 more)

### Community 7 - "Rubber Plantation Map Rules"
Cohesion: 0.07
Nodes (38): placeNodeOnGrid(), addZone(), applyRubberSceneRules(), BEDROOM_NODE, BOAT_ENDING_IDS, CANAL_RETURN_NODE, capPaimonLine(), cleanRubberText() (+30 more)

### Community 8 - "Solo & Multiplayer Stage Containers"
Cohesion: 0.11
Nodes (37): Home(), CaseTapeSummary(), countKeyCluesFound(), GameStage(), handleBackToMenu(), handleStartGame(), WakeLockSentinelLike, clearMultiplayerSession() (+29 more)

### Community 9 - "Custom Episode Generator & Schema"
Cohesion: 0.07
Nodes (48): vitest, buildFallbackCustomBlueprint(), buildGeneratorPrompt(), buildThinkingConfig(), callLocalOpenAiEpisodeGenerator(), CAR_ONLY_SFX, clampInt(), cleanShortTitle() (+40 more)

### Community 10 - "Core Architecture & SDK Docs"
Cohesion: 0.07
Nodes (23): Next.js 16 Agent Rules, Infected Tape / Werewolf Social Deduction Mode, Story Cartridge Format (.ivoice.json), Structured Turn Events (events[]), Headless Plug-in Engine API (/api/v1/*), StoryBlueprint Cartridge Schema, Story Registry (src/stories/registry.ts), Canonical AI_RULES Block (+15 more)

### Community 11 - "Multi-Provider TTS Cascade"
Cohesion: 0.12
Nodes (26): buildEffectiveDeliveryNote(), buildOpenAiInstructions(), callElevenLabsTts(), ELEVENLABS_STABILITY_BY_MOOD, escapeXml(), extractActingCues(), geminiTtsKeyCooldowns, getAzureVoice() (+18 more)

### Community 12 - "Local GPU TTS FastAPI Server"
Cohesion: 0.10
Nodes (7): _get_device(), health(), _load_tts_engine(), _resolve_reference(), synthesize(), _synthesize_sync(), SynthesizeRequest

### Community 13 - "options.ts"
Cohesion: 0.18
Nodes (9): @testing-library/jest-dom, @testing-library/react, VisualModeToggleProps, DEFAULT_OPTIONS, GameOptions, listeners, notify(), subscribe() (+1 more)

### Community 14 - "DevDependencies & Test Tooling"
Cohesion: 0.10
Nodes (25): devDependencies, jsdom@^31.0.1, @playwright/test@^1.65.2, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, @testing-library/jest-dom@^6.9.1, @testing-library/react@^16.3.3, @types/node@^20 (+17 more)

### Community 15 - "API Key Pool & Retry"
Cohesion: 0.19
Nodes (17): getAllElevenLabsKeys(), getAvailableElevenLabsKeys(), keyCooldowns, markElevenLabsKeyCooldown(), resetElevenLabsKeysForTests(), getAllGeminiKeys(), getOrderedGeminiKeys(), isAuthError() (+9 more)

### Community 16 - "Start Screen & Local Progress"
Cohesion: 0.21
Nodes (21): EndingsProgress(), handleResumeGame(), StageTranscriptEntry, clearSavedRun(), deleteCustomStory(), endingsKey(), getCustomStoryById(), parseCustomStories() (+13 more)

### Community 17 - "TTS Cache & Provider Tests"
Cohesion: 0.14
Nodes (15): {
  mockGenerateContent,
  mockAfter,
  mockBlobGet,
  mockBlobPut,
  mockEdgeToStream,
}, blobPathForKey(), CachedTtsAudio, CacheLayer, getCachedTtsAudio(), globalForTtsCache, isTtsBlobCacheEnabled(), PERSISTENT_PROVIDERS (+7 more)

### Community 18 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 19 - "Opening Voice Batch Generator"
Cohesion: 0.21
Nodes (17): checkElevenLabsQuota(), ELEVENLABS_VOICE_MAP, GEMINI_VOICE_MAP, getEnvKeys(), LINES, main(), matchesFilter(), normalizeThaiScriptText() (+9 more)

### Community 20 - "ElevenLabs TTS Acting & Streaming"
Cohesion: 0.15
Nodes (13): ElevenLabs eleven_v3 Thai Voice Acting, Text to Dialogue WebSocket (/v1/text-to-dialogue/stream-input), TTS Streaming Audio Guide, TTS Stream-Input WebSocket (/stream-input), TTS Voice Settings Guide, VoiceSettings Parameters, TTS Audio Effects Spec (EffectsSpecInput), eleven_flash_v2_5 TTS Model (+5 more)

### Community 21 - "Anti-Slop UI Design Rules"
Cohesion: 0.14
Nodes (5): antislop.md Core Rules, antislop-ui Skill, UI Skill Delivery Checklist, Apache License 2.0, frontend-design Skill

### Community 22 - "Runtime Package Dependencies"
Cohesion: 0.11
Nodes (18): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @google/genai@^3.6.1, lucide-react@^1.85.0, msedge-tts@^2.1.1, next@16.4.6, react@19.3.0 (+10 more)

### Community 23 - "Thai TTS Text Normalizer"
Cohesion: 0.20
Nodes (13): ALLOWED_ELEVENLABS_TAGS, digitsToThaiSequence(), EARLY_HOURS_THAI, formatThaiClock(), isTinyOrphanChunk(), NIGHT_HOURS_THAI, normalizeThaiForTts(), NormalizeThaiOptions (+5 more)

### Community 24 - "SdkPlayground.tsx"
Cohesion: 0.11
Nodes (20): metadata, SdkPage(), handleCopyShare(), handleCopyCode(), handleCopyInviteLink(), handleCopyShare(), handleSubmit(), buildEngineSnippet() (+12 more)

### Community 25 - "Voice Input & Action Normalizer"
Cohesion: 0.22
Nodes (10): isInteractiveTarget(), SpeechRecognitionAlternativeLike, SpeechRecognitionEventLike, SpeechRecognitionLike, SpeechRecognitionResultLike, UseVoiceInputOptions, normalizeVoiceActionText(), pickBestSpeechAlternative() (+2 more)

### Community 26 - "Latex Shed Scene Backdrop"
Cohesion: 0.27
Nodes (11): Metal Latex Coagulation Trays, Hanging Rubber Sheets on Bamboo Poles, Eerie Abandoned Twilight Atmosphere, Unlit Rusted Kerosene Storm Lantern, Latex-Stained Metal Buckets, Rubber Sheet Processing Workflow, Hand-Cranked Rubber Roller Mangle, Misty Rubber Tree Plantation and Muddy Path (+3 more)

### Community 27 - "Project Rules & Agent Setup"
Cohesion: 0.20
Nodes (7): .agent Workspace Configuration, Project iVoice, GitHub to Vercel Auto-Deployment, World-State Sandbox & AI Game Master, inkjs Deterministic Narrative Fallback, Project iVoice Agent Rules, Next.js 16 + TypeScript + Tailwind v4 Stack

### Community 28 - "SFX Generator & Vitest Config"
Cohesion: 0.20
Nodes (4): API_KEY, ASSETS, FORCE, RULES_PATH

### Community 29 - "NPM Build & Test Scripts"
Cohesion: 0.20
Nodes (10): scripts, build, dev, generate:sfx, lint, start, test, test:e2e (+2 more)

### Community 30 - "Apartment 904 Scene Backdrop"
Cohesion: 0.31
Nodes (9): High-Rise Balcony Railing, Cool Slate Rainlight vs Warm Amber Lamp Lighting Contrast, Shadowed Kitchenette Counter Area, Dark Minimalist Living Room with Sofa, Coffee Table, and Rug, Blurred Nocturnal City Skyline and Storm Clouds, Rainy Night Noir Solitude and Urban Isolation Mood, Floor-to-Ceiling Rain-Streaked Glass Windows, Apartment 904 Nighttime Interior Scene (+1 more)

### Community 31 - "Vault B2 Scene Backdrop"
Cohesion: 0.36
Nodes (8): Black Tactical Duffel Bag, Reinforced Concrete Vault Antechamber, Handheld Two-Way Radio, Vault B2 Background Image (bg-vault-b2.jpg), Overhead Fluorescent Lighting, Red Security Warning Beacon, Brushed Steel Worktable, Heavy Steel Vault Door

### Community 32 - "Floor 2 Bedroom Scene Art"
Cohesion: 0.27
Nodes (9): Stained Bed with Tattered Mosquito Net & Reed Mat, Open Wooden Double-Door Framing, Female Ghost Apparition in Traditional Thai Dress, Cold Moonlight vs. Decaying Interior Horror Mood, Floor 2 Bedroom Scene (floor2-bedroom.jpg), Broken Louvered Window & Moonlight Shaft, Wooden Vanity Table with Cracked Mirror & Draped Chair, Ajar Ornate Wooden Wardrobe (+1 more)

### Community 33 - "Health Check & Provider Status"
Cohesion: 0.42
Nodes (9): GET(), getElevenLabsKeyCount(), getGeminiKeyCount(), getTtsRoutingMode(), isAzureTtsConfigured(), isLocalTtsConfigured(), isOpenAiTtsConfigured(), shouldPrioritizeElevenLabs() (+1 more)

### Community 34 - "Paimon & Realtime Map Specs"
Cohesion: 0.25
Nodes (3): Paimon & Realtime Map Implementation Plan, MinimalMinimap SVG HUD, Rubber Plantation Showcase Episode (บ้านร้างในป่ายาง)

### Community 35 - "Ink Story Smoke Runner"
Cohesion: 0.25
Nodes (7): inkjs@^2.4.0, inkjs, compiler, fileContent, inkTsPath, match, runPath()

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

### Community 42 - "multiplayer/types.ts"
Cohesion: 0.15
Nodes (17): CaseTapePlayer, CaseTapeSummaryProps, CaseTapeTrustItem, normalizeClue(), SecretRoleRevealProps, ActionTimelineEntry, PendingAction, PlayerSecretRole (+9 more)

### Community 43 - "StageActionBar.tsx"
Cohesion: 0.16
Nodes (15): InventoryPanelProps, ITEM_ICON_RULES, resolveInventoryIcon(), StageActionBarProps, getReducedMotionServerSnapshot(), getReducedMotionSnapshot(), segmentThaiFallback(), segmentWords() (+7 more)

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
Cohesion: 0.29
Nodes (4): ibmPlexMono, inter, metadata, notoSansThai

### Community 49 - "ElevenLabs Sound Effects Skill"
Cohesion: 0.33
Nodes (5): Spatial Soundscape & Foley Engine, SFX Audio Output Formats, SFX Conversion Parameters, eleven_text_to_sound_v3 (SFX v3), ElevenLabs Sound Effects Skill

### Community 50 - "ElevenLabs CLI & SDK Setup"
Cohesion: 0.33
Nodes (5): ELEVENLABS_API_KEY & Onboard Auth, @elevenlabs/cli Tool, @elevenlabs/elevenlabs-js SDK, Sound Effects Installation Guide, TTS Installation & Migration Guide

### Community 51 - "ESLint Next.js Configuration"
Cohesion: 0.33
Nodes (5): eslintConfig, eslint@^9, eslint-config-next@16.4.6, eslint, eslint-config-next

### Community 52 - "Muddy Riverbank Scene Art"
Cohesion: 0.60
Nodes (5): Lit Flashlight on Muddy Riverbank, Misty Nocturnal Rubber Plantation, Riverbank Scene (Rubber House), Tapped Rubber Trees with Latex Cups, Dark Muddy Riverbank and Water Edge

### Community 53 - "Audio Waveform Visualizer"
Cohesion: 0.53
Nodes (5): getReducedMotionServerSnapshot(), getReducedMotionSnapshot(), subscribeReducedMotion(), WaveformVisualizer(), WaveformVisualizerProps

### Community 54 - "StoryBlueprint"
Cohesion: 0.12
Nodes (21): CustomEpisodeStudioProps, GeneratedPreview, StageNotesDrawerProps, TieredStoryChoice, advanceInkStory(), createStoryInstance(), getCompiledStoryJson(), getCurrentInkChoices() (+13 more)

### Community 55 - "CustomEpisodeStudio.tsx"
Cohesion: 0.18
Nodes (19): CustomEpisodeStudio(), handleGenerate(), DURATION_OPTIONS, SpeechRecLike, THEME_OPTIONS, cleanNickname(), getSavedNickname(), MultiplayerLobby() (+11 more)

### Community 56 - "react"
Cohesion: 0.19
Nodes (15): class-variance-authority, react, MinimalMinimap(), truncateLabel(), SecretRoleReveal(), formatCompactLocation(), StageHeaderProps, Badge() (+7 more)

### Community 57 - "Gemini PCM-to-WAV Audio Helper"
Cohesion: 0.50
Nodes (3): getAvailableGeminiTtsKeys(), synthesizeWithGemini(), pcm16ToWavBase64()

### Community 59 - "state.ts"
Cohesion: 0.15
Nodes (12): cloneSceneMap(), INITIAL_CLUBROOM_WORLD_STATE, applyTurnToGameState(), clamp(), createGameState(), truncate(), DirectorTurnResponse, buildSilentWavBase64() (+4 more)

### Community 62 - "phase1-qa.test.tsx"
Cohesion: 0.18
Nodes (10): engineControl, makeRoom(), makeTurn(), makeRoom(), makeTurn(), diffTurnConsequences(), CLUBROOM_404_BLUEPRINT, createInitialGameState() (+2 more)

### Community 63 - "room-store.ts"
Cohesion: 0.22
Nodes (16): buildVoteVerdict(), computeSuspectTally(), createRoom(), formatSpeakerLabel(), generatePublicPlayerId(), generateSecretPlayerId(), getPendingActionSummaries(), globalForRooms (+8 more)

### Community 64 - "room-store.test.ts"
Cohesion: 0.14
Nodes (6): resetRoomStoreForTests(), RoomStorageAdapter, RoomStorageRecord, setRoomStorageAdapterForTests(), mockedGenerateNextTurn, MultiplayerRoom

### Community 65 - "getStorageAdapter"
Cohesion: 0.31
Nodes (6): createMemoryAdapter(), getRedisConfig(), getStorageAdapter(), hasBlobStorage(), pruneExpiredMemoryRooms(), warnIfVercelWithoutSharedStore()

### Community 66 - "Architecture & Core Modules"
Cohesion: 0.20
Nodes (9): 1. Frontend Stage & UI, 2. AI Game Master & Narrative Engine, 3. Built-in Episodes (`src/stories/registry.ts`), 5. Multiplayer, Persistence & API Surface, Architecture & Core Modules, Non-Obvious Rules & Pitfalls, Project iVoice — Project Context, Start Here (Knowledge Graph & Context Pointers) (+1 more)

### Community 67 - "getRoomTtlMs"
Cohesion: 0.54
Nodes (3): blobPathForRoom(), createBlobAdapter(), getRoomTtlMs()

## Knowledge Gaps
- **38 isolated node(s):** `Infected Tape / Werewolf Social Deduction Mode`, `Structured Turn Events (events[])`, `Five Canonical Story Themes`, `Local TTS Python Stack (f5-tts-th + FastAPI)`, `Room Store Adapter (In-Memory / KV)` (+33 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 365 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `HorrorAudioEngine` connect `Audio Engine & TTS Types` to `Solo & Multiplayer Stage Containers`, `Voice Input & Action Normalizer`, `Soundscape Audio Unit Tests`, `phase1-qa.test.tsx`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `generateNextTurn()` (e.g. with `2. AI Game Master & Narrative Engine` and `routes.test.ts`) actually correct?**
  _`generateNextTurn()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Infected Tape / Werewolf Social Deduction Mode`, `Structured Turn Events (events[])`, `Five Canonical Story Themes` to the rest of the system?**
  _38 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Next.js API Routes & Auth` be split into smaller, more focused modules?**
  _Cohesion score 0.057464569986410405 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `Custom Episode Generator & Schema` to `Next.js API Routes & Auth`, `room-store.test.ts`, `AI Story Director Core`, `Soundscape Audio Unit Tests`, `StartScreen.tsx`, `Rubber Plantation Map Rules`, `Solo & Multiplayer Stage Containers`, `options.ts`, `DevDependencies & Test Tooling`, `API Key Pool & Retry`, `TTS Cache & Provider Tests`, `Voice Input & Action Normalizer`, `StoryBlueprint`, `Thai TTS Text Normalizer`, `Gemini PCM-to-WAV Audio Helper`, `state.ts`, `SFX Generator & Vitest Config`, `phase1-qa.test.tsx`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **Should `stories/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09259259259259259 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Next.js API Routes & Auth` to `Health Check & Provider Status`, `[code]/route.ts`, `StartScreen.tsx`, `DevDependencies & Test Tooling`, `Root Layout & Typography`, `TTS Cache & Provider Tests`, `Runtime Package Dependencies`, `SdkPlayground.tsx`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._