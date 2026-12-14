# Graph Report - iVoice  (2026-12-14)

## Corpus Check
- 181 files · ~126,609 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 4 file(s) not represented in the graph (top: .example 1, (none) 1, .ico 1)

## Summary
- 1201 nodes · 3078 edges · 62 communities (57 shown, 5 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 104 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Next.js API Routes & Auth
- Ink Engine & Stage Props
- Co-op Room Store & Polling
- Audio Engine & TTS Types
- AI Story Director Core
- Soundscape Audio Unit Tests
- Lobby & Episode Studio UI
- Rubber Plantation Map Rules
- Solo & Multiplayer Stage Containers
- Custom Episode Generator & Schema
- Core Architecture & SDK Docs
- Multi-Provider TTS Cascade
- Local GPU TTS FastAPI Server
- Stage Header & Minimap Tests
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
- Headless SDK Playground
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
- Ending Summary & Progress Cards
- Typewriter Thai Subtitle Component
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
- Story Design Rules Loader
- OpenGraph Social Preview Image
- Minimal Minimap HUD Component
- Gemini PCM-to-WAV Audio Helper
- Playwright E2E Configuration

## God Nodes (most connected - your core abstractions)
1. `HorrorAudioEngine` - 70 edges
2. `generateNextTurn()` - 47 edges
3. `GameStage()` - 40 edges
4. `MultiplayerStage()` - 32 edges
5. `Button` - 29 edges
6. `StoryBlueprint` - 28 edges
7. `vitest` - 26 edges
8. `guardApiRequest()` - 25 edges
9. `react` - 24 edges
10. `getEnvLimit()` - 24 edges

## Surprising Connections (you probably didn't know these)
- `TurnProcessingBeat Story-Agnostic Waiting State` --semantically_similar_to--> `Anti-Boredom & Latency Masking`  [INFERRED] [semantically similar]
  tasks/plan-phase4-game-feel.md → docs/CLAUDE_BRAINSTORM_BRIEF.md
- `Procedural Endless Episode Generator` --semantically_similar_to--> `Custom Episode Studio & Sanitizer`  [INFERRED] [semantically similar]
  tasks/tasks-you.md → docs/superpowers/specs/2026-12-11-ivoice-gameplay-overhaul-design.md
- `TTS Audio Effects Spec (EffectsSpecInput)` --semantically_similar_to--> `Spatial Soundscape & Foley Engine`  [INFERRED] [semantically similar]
  .agent/skills/text-to-speech/SKILL.md → .agent/rules/ivoice.md
- `Project iVoice` --references--> `Infected Tape / Werewolf Social Deduction Mode`  [EXTRACTED]
  README.md → docs/CLAUDE_BRAINSTORM_BRIEF.md
- `Checkpoint 4 Kids Classroom Workshop & BYOK` --conceptually_related_to--> `Story Cartridge Format (.ivoice.json)`  [INFERRED]
  tasks/checkpoints-official-quest.md → docs/EMBED_AND_SDK.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **iVoice Voice-First Narrative & Spatial Audio Pipeline** — agent_rules_ivoice_ai_game_master, agent_rules_ivoice_eleven_v3_tts, agent_rules_ivoice_spatial_soundscape, agent_rules_ivoice_voice_first_stage [EXTRACTED 1.00]
- **Anti-Slop & Intentional Visual Design Principles** — agent_skills_antislop_ui_skill_color_restraint, agent_skills_antislop_ui_skill_purposeful_decoration, agent_skills_frontend_design_skill_subject_grounding, agent_skills_frontend_design_skill_restraint_and_copy [INFERRED 0.85]
- **ElevenLabs Real-Time Streaming Architecture** — agent_skills_text_to_speech_skill_eleven_v4_turbo, agent_skills_text_to_speech_skill_eleven_flash_v2_5, agent_skills_text_to_speech_references_streaming_dialogue_ws, agent_skills_text_to_speech_references_streaming_stream_input_ws [EXTRACTED 1.00]
- **Paimon Companion & Realtime Map Vertical Slice** — docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_paimon_companion, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_dual_display_modes, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_scenemap_delta, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_rubber_plantation [EXTRACTED 1.00]
- **Bounded Sandbox Narrative Contract** — docs_story_design_rules_bounded_sandbox, docs_story_design_rules_anti_godmoding, docs_story_authoring_truth_sheet, docs_superpowers_specs_2026_12_11_ivoice_gameplay_overhaul_design_two_frame_engine [INFERRED 0.95]
- **Co-op Asymmetric Drama & Latency Masking Loop** — tasks_plan_phase3_multiplayer_coop_room_architecture, tasks_plan_phase4_game_feel_turn_processing_beat, tasks_plan_phase4_game_feel_secret_whisper, docs_claude_brainstorm_brief_asymmetric_audio [INFERRED 0.85]

## Communities (62 total, 5 thin omitted)

### Community 0 - "Next.js API Routes & Auth"
Cohesion: 0.06
Nodes (78): nextConfig, next, zod, ActionSchema, maxDuration, POST(), JoinRoomSchema, POST() (+70 more)

### Community 1 - "Ink Engine & Stage Props"
Cohesion: 0.05
Nodes (65): vitest, CustomEpisodeStudioProps, GeneratedPreview, MinimalMinimapProps, StageNotesDrawerProps, StartScreenProps, advanceInkStory(), createStoryInstance() (+57 more)

### Community 2 - "Co-op Room Store & Polling"
Cohesion: 0.06
Nodes (64): extractPlayerId(), GET(), POST(), ROOM_POLL_HEADERS, RoomControlSchema, CaseTapeSummaryProps, assignSecretRoles(), buildVoteVerdict() (+56 more)

### Community 3 - "Audio Engine & TTS Types"
Cohesion: 0.07
Nodes (14): TtsRequest, ActiveSfxEntry, applyLoopEdgeCrossfade(), CrossfadeLoopHandle, HorrorAudioEngine, makeSoftClipCurve(), SFX_GAIN_SCALE, SFX_URLS (+6 more)

### Community 4 - "AI Story Director Core"
Cohesion: 0.07
Nodes (52): @google/genai@^3.6.1, @google/genai, PlayQueueOptions, applyWorldStateUpdate(), buildDirectorSystemPrompt(), buildFallbackClimaxCrisis(), buildForcedTimeoutSegment(), buildGenericDemoTurn() (+44 more)

### Community 5 - "Soundscape Audio Unit Tests"
Cohesion: 0.06
Nodes (17): AudioContextStub, makeAudioBuffer(), MockAnalyserNode, MockAudioBuffer, MockAudioBufferSourceNode, MockAudioContext, MockAudioNode, MockAudioParam (+9 more)

### Community 6 - "Lobby & Episode Studio UI"
Cohesion: 0.13
Nodes (33): class-variance-authority, lucide-react, react, CustomEpisodeStudio(), DURATION_OPTIONS, SpeechRecLike, THEME_OPTIONS, BUILTIN_SUMMARIES (+25 more)

### Community 7 - "Rubber Plantation Map Rules"
Cohesion: 0.07
Nodes (39): placeNodeOnGrid(), addZone(), applyRubberSceneRules(), BEDROOM_NODE, BOAT_ENDING_IDS, CANAL_RETURN_NODE, capPaimonLine(), cleanRubberText() (+31 more)

### Community 8 - "Solo & Multiplayer Stage Containers"
Cohesion: 0.14
Nodes (34): Home(), countKeyCluesFound(), GameStage(), WakeLockSentinelLike, clearMultiplayerSession(), MultiplayerStage(), readMultiplayerSession(), saveMultiplayerSession() (+26 more)

### Community 9 - "Custom Episode Generator & Schema"
Cohesion: 0.10
Nodes (35): buildFallbackCustomBlueprint(), buildThinkingConfig(), callLocalOpenAiEpisodeGenerator(), CAR_ONLY_SFX, clampInt(), cleanShortTitle(), CustomEpisodeOptions, ensureStringLength() (+27 more)

### Community 10 - "Core Architecture & SDK Docs"
Cohesion: 0.07
Nodes (23): Next.js 16 Agent Rules, Infected Tape / Werewolf Social Deduction Mode, Story Cartridge Format (.ivoice.json), Structured Turn Events (events[]), Headless Plug-in Engine API (/api/v1/*), StoryBlueprint Cartridge Schema, Story Registry (src/stories/registry.ts), Canonical AI_RULES Block (+15 more)

### Community 11 - "Multi-Provider TTS Cascade"
Cohesion: 0.13
Nodes (26): buildEffectiveDeliveryNote(), buildOpenAiInstructions(), callElevenLabsTts(), ELEVENLABS_STABILITY_BY_MOOD, escapeXml(), extractActingCues(), geminiTtsKeyCooldowns, getAzureVoice() (+18 more)

### Community 12 - "Local GPU TTS FastAPI Server"
Cohesion: 0.10
Nodes (7): _get_device(), health(), _load_tts_engine(), _resolve_reference(), synthesize(), _synthesize_sync(), SynthesizeRequest

### Community 13 - "Stage Header & Minimap Tests"
Cohesion: 0.13
Nodes (19): @testing-library/jest-dom, @testing-library/react, MultiplayerLobbyProps, formatCompactLocation(), StageHeader(), StageHeaderProps, Harness(), makeRoom() (+11 more)

### Community 14 - "DevDependencies & Test Tooling"
Cohesion: 0.12
Nodes (21): devDependencies, jsdom@^31.0.1, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, @testing-library/jest-dom@^6.9.1, @testing-library/react@^16.3.3, @types/node@^20, @types/react@^19 (+13 more)

### Community 15 - "API Key Pool & Retry"
Cohesion: 0.19
Nodes (17): getAllElevenLabsKeys(), getAvailableElevenLabsKeys(), keyCooldowns, markElevenLabsKeyCooldown(), resetElevenLabsKeysForTests(), getAllGeminiKeys(), getOrderedGeminiKeys(), isAuthError() (+9 more)

### Community 16 - "Start Screen & Local Progress"
Cohesion: 0.29
Nodes (19): StartScreen(), clearSavedRun(), deleteCustomStory(), endingsKey(), getCustomStoryById(), parseCustomStories(), parseEndingIds(), parseSavedRun() (+11 more)

### Community 17 - "TTS Cache & Provider Tests"
Cohesion: 0.15
Nodes (14): {
  mockGenerateContent,
  mockAfter,
  mockBlobGet,
  mockBlobPut,
  mockEdgeToStream,
}, blobPathForKey(), CachedTtsAudio, CacheLayer, getCachedTtsAudio(), globalForTtsCache, isTtsBlobCacheEnabled(), PERSISTENT_PROVIDERS (+6 more)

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
Cohesion: 0.12
Nodes (16): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, lucide-react@^1.85.0, msedge-tts@^2.1.1, next@16.4.6, react@19.3.0, react-dom@19.3.0 (+8 more)

### Community 23 - "Thai TTS Text Normalizer"
Cohesion: 0.20
Nodes (14): ALLOWED_ELEVENLABS_TAGS, digitsToThaiSequence(), EARLY_HOURS_THAI, formatThaiClock(), isTinyOrphanChunk(), NIGHT_HOURS_THAI, normalizeThaiForTts(), NormalizeThaiOptions (+6 more)

### Community 24 - "Headless SDK Playground"
Cohesion: 0.23
Nodes (11): metadata, SdkPage(), buildEngineSnippet(), ENGINE_TABS, EngineTab, EventLogEntry, SdkPlayground(), StoryCatalogItem (+3 more)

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
Nodes (5): @vitejs/plugin-react@^6.3.1, @vitejs/plugin-react, API_KEY, ASSETS, FORCE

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

### Community 42 - "Ending Summary & Progress Cards"
Cohesion: 0.36
Nodes (6): CaseTapePlayer, CaseTapeSummary(), CaseTapeTrustItem, normalizeClue(), resolveEndingTier(), EndingsProgress()

### Community 43 - "Typewriter Thai Subtitle Component"
Cohesion: 0.43
Nodes (7): getReducedMotionServerSnapshot(), getReducedMotionSnapshot(), segmentThaiFallback(), segmentWords(), subscribeReducedMotion(), TypewriterSubtitle(), TypewriterSubtitleProps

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

### Community 54 - "Story Design Rules Loader"
Cohesion: 0.40
Nodes (3): buildGeneratorPrompt(), getStoryDesignRulesPrompt(), RULES_PATH

### Community 55 - "OpenGraph Social Preview Image"
Cohesion: 0.40
Nodes (3): alt, contentType, size

### Community 56 - "Minimal Minimap HUD Component"
Cohesion: 0.70
Nodes (4): MinimalMinimap(), truncateLabel(), getAdjacentNodes(), getSpottedItemsAtNode()

### Community 57 - "Gemini PCM-to-WAV Audio Helper"
Cohesion: 0.50
Nodes (3): getAvailableGeminiTtsKeys(), synthesizeWithGemini(), pcm16ToWavBase64()

## Knowledge Gaps
- **38 isolated node(s):** `Project iVoice`, `GitHub to Vercel Auto-Deployment`, `Next.js 16 + TypeScript + Tailwind v4 Stack`, `World-State Sandbox & AI Game Master`, `inkjs Deterministic Narrative Fallback` (+33 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 335 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `HorrorAudioEngine` connect `Audio Engine & TTS Types` to `Solo & Multiplayer Stage Containers`, `Voice Input & Action Normalizer`, `Soundscape Audio Unit Tests`, `Stage Header & Minimap Tests`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `generateNextTurn()` (e.g. with `routes.test.ts` and `v1-sdk.test.ts`) actually correct?**
  _`generateNextTurn()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Project iVoice`, `GitHub to Vercel Auto-Deployment`, `Next.js 16 + TypeScript + Tailwind v4 Stack` to the rest of the system?**
  _38 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Next.js API Routes & Auth` be split into smaller, more focused modules?**
  _Cohesion score 0.05858585858585859 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `Ink Engine & Stage Props` to `Next.js API Routes & Auth`, `Co-op Room Store & Polling`, `AI Story Director Core`, `Soundscape Audio Unit Tests`, `Rubber Plantation Map Rules`, `Custom Episode Generator & Schema`, `Stage Header & Minimap Tests`, `DevDependencies & Test Tooling`, `API Key Pool & Retry`, `TTS Cache & Provider Tests`, `Thai TTS Text Normalizer`, `Gemini PCM-to-WAV Audio Helper`, `SFX Generator & Vitest Config`, `Voice Input & Action Normalizer`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `Ink Engine & Stage Props` be split into smaller, more focused modules?**
  _Cohesion score 0.05132317562149158 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Next.js API Routes & Auth` to `Health Check & Provider Status`, `Co-op Room Store & Polling`, `Lobby & Episode Studio UI`, `DevDependencies & Test Tooling`, `Root Layout & Typography`, `TTS Cache & Provider Tests`, `Runtime Package Dependencies`, `OpenGraph Social Preview Image`, `Headless SDK Playground`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._