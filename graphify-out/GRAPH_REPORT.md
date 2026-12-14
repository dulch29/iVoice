# Graph Report - iVoice  (2026-12-15)

## Corpus Check
- 146 files · ~426,147 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 4 file(s) not represented in the graph (top: .example 1, (none) 1, .ico 1)

## Summary
- 1269 nodes · 3300 edges · 58 communities (53 shown, 5 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 109 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `548b4d1d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Next.js API Routes & Auth
- stories/types.ts
- room-store.ts
- Audio Engine & TTS Types
- AI Story Director Core
- Soundscape Audio Unit Tests
- StoryBlueprint
- Rubber Plantation Map Rules
- GameStage.tsx
- Custom Episode Generator & Schema
- Core Architecture & SDK Docs
- tts.ts
- Local GPU TTS FastAPI Server
- stages.test.tsx
- devDependencies
- API Key Pool & Retry
- Start Screen & Local Progress
- recap-generator.ts
- TypeScript Compiler Config
- Opening Voice Batch Generator
- ElevenLabs TTS Acting & Streaming
- Anti-Slop UI Design Rules
- Runtime Package Dependencies
- MultiplayerLobby.tsx
- Voice Input & Action Normalizer
- Latex Shed Scene Backdrop
- Project Rules & Agent Setup
- SFX Generator & Vitest Config
- NPM Build & Test Scripts
- Apartment 904 Scene Backdrop
- Vault B2 Scene Backdrop
- Floor 2 Bedroom Scene Art
- Paimon & Realtime Map Specs
- Ink Story Smoke Runner
- House Back Exterior Scene Art
- House Front Exterior Scene Art
- Highway 2AM Scene Backdrop
- Canal Boat Scene Art
- Floor 1 Shrine Scene Art
- Riverbank Clear Scene Art
- ui-primitives.test.tsx
- Planning & Task Breakdown Skill
- Menu School Horror Backdrop
- Capsized Canal Boat Scene Art
- Floor 2 Widow Scene Art
- Root Layout & Typography
- ElevenLabs Sound Effects Skill
- ElevenLabs CLI & SDK Setup
- package.json
- Muddy Riverbank Scene Art
- ink-engine.ts
- phase1-qa.test.tsx
- state.ts
- registry.ts
- PITCH_SCRIPT_90S.md

## God Nodes (most connected - your core abstractions)
1. `HorrorAudioEngine` - 72 edges
2. `generateNextTurn()` - 48 edges
3. `GameStage()` - 43 edges
4. `MultiplayerStage()` - 36 edges
5. `Button` - 33 edges
6. `StoryBlueprint` - 28 edges
7. `vitest` - 27 edges
8. `guardApiRequest()` - 27 edges
9. `getEnvLimit()` - 26 edges
10. `react` - 25 edges

## Surprising Connections (you probably didn't know these)
- `2. AI Game Master & Narrative Engine` --references--> `generateNextTurn()`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/ai/director.ts
- `5. Multiplayer, Persistence & API Surface` --references--> `health()`  [INFERRED]
  docs/PROJECT_CONTEXT.md → scripts/local-tts/server.py
- `4. TTS Cascade & Spatial Audio` --references--> `HorrorAudioEngine`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/lib/audio/soundscape.ts
- `4. TTS Cascade & Spatial Audio` --references--> `VoiceDspProfile`  [INFERRED]
  docs/PROJECT_CONTEXT.md → src/stories/types.ts
- `Procedural Endless Episode Generator` --semantically_similar_to--> `Custom Episode Studio & Sanitizer`  [INFERRED] [semantically similar]
  tasks/tasks-you.md → docs/superpowers/specs/2026-12-11-ivoice-gameplay-overhaul-design.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **ElevenLabs Real-Time Streaming Architecture** — agent_skills_text_to_speech_skill_eleven_v4_turbo, agent_skills_text_to_speech_skill_eleven_flash_v2_5, agent_skills_text_to_speech_references_streaming_dialogue_ws, agent_skills_text_to_speech_references_streaming_stream_input_ws [EXTRACTED 1.00]
- **iVoice Voice-First Narrative & Spatial Audio Pipeline** — agent_rules_ivoice_ai_game_master, agent_rules_ivoice_eleven_v3_tts, agent_rules_ivoice_spatial_soundscape, agent_rules_ivoice_voice_first_stage [EXTRACTED 1.00]
- **Paimon Companion & Realtime Map Vertical Slice** — docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_paimon_companion, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_dual_display_modes, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_scenemap_delta, docs_superpowers_specs_2026_12_13_paimon_realtime_map_design_rubber_plantation [EXTRACTED 1.00]
- **Anti-Slop & Intentional Visual Design Principles** — agent_skills_antislop_ui_skill_color_restraint, agent_skills_antislop_ui_skill_purposeful_decoration, agent_skills_frontend_design_skill_subject_grounding, agent_skills_frontend_design_skill_restraint_and_copy [INFERRED 0.85]
- **Co-op Asymmetric Drama & Latency Masking Loop** — tasks_plan_phase3_multiplayer_coop_room_architecture, tasks_plan_phase4_game_feel_turn_processing_beat, tasks_plan_phase4_game_feel_secret_whisper, docs_claude_brainstorm_brief_asymmetric_audio [INFERRED 0.85]
- **Bounded Sandbox Narrative Contract** — docs_story_design_rules_bounded_sandbox, docs_story_design_rules_anti_godmoding, docs_story_authoring_truth_sheet, docs_superpowers_specs_2026_12_11_ivoice_gameplay_overhaul_design_two_frame_engine [INFERRED 0.95]

## Communities (58 total, 5 thin omitted)

### Community 0 - "Next.js API Routes & Auth"
Cohesion: 0.05
Nodes (83): nextConfig, next, zod, ActionSchema, maxDuration, POST(), JoinRoomSchema, POST() (+75 more)

### Community 1 - "stories/types.ts"
Cohesion: 0.10
Nodes (25): MinimalMinimapProps, PlayQueueOptions, applyMapDelta(), ensureEdge(), hasEdge(), MAX_SCENE_MAP_NODES, normalizeName(), RING1_OFFSETS (+17 more)

### Community 2 - "room-store.ts"
Cohesion: 0.06
Nodes (68): extractPlayerId(), GET(), POST(), ROOM_POLL_HEADERS, RoomControlSchema, CaseTapeSummaryProps, SecretRoleRevealProps, assignSecretRoles() (+60 more)

### Community 3 - "Audio Engine & TTS Types"
Cohesion: 0.06
Nodes (23): 1. Frontend Stage & UI, 2. AI Game Master & Narrative Engine, 3. Built-in Episodes (`src/stories/registry.ts`), 4. TTS Cascade & Spatial Audio, Architecture & Core Modules, Non-Obvious Rules & Pitfalls, Project iVoice — Project Context, Start Here (Knowledge Graph & Context Pointers) (+15 more)

### Community 4 - "AI Story Director Core"
Cohesion: 0.10
Nodes (43): applyWorldStateUpdate(), buildDirectorSystemPrompt(), buildFallbackClimaxCrisis(), buildForcedTimeoutSegment(), buildGenericDemoTurn(), buildPacingDirective(), buildPrematureEndingInterruption(), buildRubberPlantationDemoTurn() (+35 more)

### Community 5 - "Soundscape Audio Unit Tests"
Cohesion: 0.06
Nodes (17): AudioContextStub, makeAudioBuffer(), MockAnalyserNode, MockAudioBuffer, MockAudioBufferSourceNode, MockAudioContext, MockAudioNode, MockAudioParam (+9 more)

### Community 6 - "StoryBlueprint"
Cohesion: 0.18
Nodes (14): lucide-react, CustomEpisodeStudioProps, DURATION_OPTIONS, GeneratedPreview, SpeechRecLike, THEME_OPTIONS, EndingsProgress(), StageNotesDrawer() (+6 more)

### Community 7 - "Rubber Plantation Map Rules"
Cohesion: 0.08
Nodes (36): placeNodeOnGrid(), addZone(), applyRubberSceneRules(), BEDROOM_NODE, BOAT_ENDING_IDS, CANAL_RETURN_NODE, capPaimonLine(), cleanRubberText() (+28 more)

### Community 8 - "GameStage.tsx"
Cohesion: 0.14
Nodes (30): react, Home(), countKeyCluesFound(), normalizeClue(), GameStage(), WakeLockSentinelLike, MultiplayerLobbyProps, clearMultiplayerSession() (+22 more)

### Community 9 - "Custom Episode Generator & Schema"
Cohesion: 0.08
Nodes (47): buildDefaultCompanionMode(), buildDefaultSceneMap(), buildFallbackCustomBlueprint(), buildGeneratorPrompt(), buildThinkingConfig(), callLocalOpenAiEpisodeGenerator(), CAR_ONLY_SFX, clampInt() (+39 more)

### Community 10 - "Core Architecture & SDK Docs"
Cohesion: 0.07
Nodes (23): Next.js 16 Agent Rules, Infected Tape / Werewolf Social Deduction Mode, Story Cartridge Format (.ivoice.json), Structured Turn Events (events[]), Headless Plug-in Engine API (/api/v1/*), StoryBlueprint Cartridge Schema, Story Registry (src/stories/registry.ts), Canonical AI_RULES Block (+15 more)

### Community 11 - "tts.ts"
Cohesion: 0.05
Nodes (71): @vercel/blob, GET(), getAllElevenLabsKeys(), getAvailableElevenLabsKeys(), getElevenLabsKeyCount(), keyCooldowns, markElevenLabsKeyCooldown(), resetElevenLabsKeysForTests() (+63 more)

### Community 12 - "Local GPU TTS FastAPI Server"
Cohesion: 0.10
Nodes (8): 5. Multiplayer, Persistence & API Surface, _get_device(), health(), _load_tts_engine(), _resolve_reference(), synthesize(), _synthesize_sync(), SynthesizeRequest

### Community 13 - "stages.test.tsx"
Cohesion: 0.13
Nodes (22): @testing-library/jest-dom, @testing-library/react, formatSpeakerLabel(), IMPACT_SFX, makeTranscriptItem(), PrefetchedAudio, resolveEndingSfx(), useVoicePlayback() (+14 more)

### Community 14 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, eslint, eslint-config-next, jsdom, @playwright/test, tailwindcss, @tailwindcss/turbopack, @testing-library/jest-dom (+7 more)

### Community 15 - "API Key Pool & Retry"
Cohesion: 0.23
Nodes (15): getAllGeminiKeys(), getGeminiKeyCount(), getOrderedGeminiKeys(), isAuthError(), isNonFailoverError(), isRateLimitError(), keyCooldowns, markGeminiKeyRateLimited() (+7 more)

### Community 16 - "Start Screen & Local Progress"
Cohesion: 0.19
Nodes (26): BUILTIN_SUMMARIES, MenuPanel, OptionSwitch(), PANEL_TITLES, StartScreen(), StartScreenProps, clearSavedRun(), deleteCustomStory() (+18 more)

### Community 17 - "recap-generator.ts"
Cohesion: 0.18
Nodes (17): buildDemoStoryRecap(), buildFallbackMvpTag(), buildRecapPrompt(), buildRecapThinkingConfig(), cleanSnippet(), formatRecapShareText(), GeminiRecapPayloadSchema, generateStoryRecap() (+9 more)

### Community 18 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 19 - "Opening Voice Batch Generator"
Cohesion: 0.16
Nodes (21): @google/genai, msedge-tts, ALLOWED_ELEVENLABS_TAGS, checkElevenLabsQuota(), ELEVENLABS_STABILITY_BY_MOOD, ELEVENLABS_VOICE_MAP, GEMINI_VOICE_MAP, getEnvKeys() (+13 more)

### Community 20 - "ElevenLabs TTS Acting & Streaming"
Cohesion: 0.15
Nodes (13): ElevenLabs eleven_v3 Thai Voice Acting, Text to Dialogue WebSocket (/v1/text-to-dialogue/stream-input), TTS Streaming Audio Guide, TTS Stream-Input WebSocket (/stream-input), TTS Voice Settings Guide, VoiceSettings Parameters, TTS Audio Effects Spec (EffectsSpecInput), eleven_flash_v2_5 TTS Model (+5 more)

### Community 21 - "Anti-Slop UI Design Rules"
Cohesion: 0.14
Nodes (5): antislop.md Core Rules, antislop-ui Skill, UI Skill Delivery Checklist, Apache License 2.0, frontend-design Skill

### Community 22 - "Runtime Package Dependencies"
Cohesion: 0.15
Nodes (13): dependencies, class-variance-authority, clsx, @google/genai, inkjs, lucide-react, msedge-tts, next (+5 more)

### Community 24 - "MultiplayerLobby.tsx"
Cohesion: 0.15
Nodes (24): metadata, SdkPage(), CustomEpisodeStudio(), BUILTIN_SUMMARIES, cleanNickname(), getSavedNickname(), MultiplayerLobby(), saveNickname() (+16 more)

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
Cohesion: 0.18
Nodes (5): @vitejs/plugin-react, API_KEY, ASSETS, FORCE, RULES_PATH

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

### Community 34 - "Paimon & Realtime Map Specs"
Cohesion: 0.25
Nodes (3): Paimon & Realtime Map Implementation Plan, MinimalMinimap SVG HUD, Rubber Plantation Showcase Episode (บ้านร้างในป่ายาง)

### Community 35 - "Ink Story Smoke Runner"
Cohesion: 0.29
Nodes (6): inkjs, compiler, fileContent, inkTsPath, match, runPath()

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

### Community 43 - "ui-primitives.test.tsx"
Cohesion: 0.17
Nodes (15): CaseTapePlayer, CaseTapeSummary(), handleGenerateRecap(), CaseTapeTrustItem, resolveEndingTier(), formatCompactLocation(), StageHeader(), StageHeaderProps (+7 more)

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

### Community 51 - "package.json"
Cohesion: 0.12
Nodes (16): eslintConfig, name, private, version, clsx, eslint, eslint-config-next, jsdom (+8 more)

### Community 52 - "Muddy Riverbank Scene Art"
Cohesion: 0.60
Nodes (5): Lit Flashlight on Muddy Riverbank, Misty Nocturnal Rubber Plantation, Riverbank Scene (Rubber House), Tapped Rubber Trees with Latex Cups, Dark Muddy Riverbank and Water Edge

### Community 54 - "ink-engine.ts"
Cohesion: 0.23
Nodes (11): StageActionBarProps, TieredStoryChoice, advanceInkStory(), createStoryInstance(), getCompiledStoryJson(), getCurrentInkChoices(), InkAdvanceResult, matchChoiceIndexFromText() (+3 more)

### Community 56 - "phase1-qa.test.tsx"
Cohesion: 0.11
Nodes (25): class-variance-authority, InventoryPanel(), InventoryPanelProps, ITEM_ICON_RULES, resolveInventoryIcon(), MinimalMinimap(), truncateLabel(), SecretRoleReveal() (+17 more)

### Community 59 - "state.ts"
Cohesion: 0.14
Nodes (13): @playwright/test, cloneSceneMap(), applyTurnToGameState(), clamp(), createGameState(), truncate(), DirectorTurnResponse, HistoryEntry (+5 more)

### Community 62 - "registry.ts"
Cohesion: 0.16
Nodes (18): vitest, APARTMENT_904_BLUEPRINT, INITIAL_APARTMENT_WORLD_STATE, CLUBROOM_404_BLUEPRINT, createInitialGameState(), INITIAL_CLUBROOM_WORLD_STATE, HIGHWAY_2AM_BLUEPRINT, INITIAL_HIGHWAY_WORLD_STATE (+10 more)

## Knowledge Gaps
- **46 isolated node(s):** `react-dom`, `@tailwindcss/turbopack`, `@types/node`, `@types/react`, `@types/react-dom` (+41 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 381 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `HorrorAudioEngine` connect `Audio Engine & TTS Types` to `Soundscape Audio Unit Tests`, `GameStage.tsx`, `stages.test.tsx`, `phase1-qa.test.tsx`, `Voice Input & Action Normalizer`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `generateNextTurn()` (e.g. with `2. AI Game Master & Narrative Engine` and `routes.test.ts`) actually correct?**
  _`generateNextTurn()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `react-dom`, `@tailwindcss/turbopack`, `@types/node` to the rest of the system?**
  _46 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Next.js API Routes & Auth` be split into smaller, more focused modules?**
  _Cohesion score 0.0529595015576324 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `registry.ts` to `Next.js API Routes & Auth`, `room-store.ts`, `AI Story Director Core`, `Soundscape Audio Unit Tests`, `Rubber Plantation Map Rules`, `Custom Episode Generator & Schema`, `ui-primitives.test.tsx`, `tts.ts`, `stages.test.tsx`, `API Key Pool & Retry`, `recap-generator.ts`, `package.json`, `phase1-qa.test.tsx`, `Voice Input & Action Normalizer`, `state.ts`, `SFX Generator & Vitest Config`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Should `stories/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09686609686609686 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Next.js API Routes & Auth` to `room-store.ts`, `tts.ts`, `Root Layout & Typography`, `Start Screen & Local Progress`, `package.json`, `MultiplayerLobby.tsx`?**
  _High betweenness centrality (0.035) - this node is a cross-community bridge._