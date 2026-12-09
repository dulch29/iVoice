import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function loadEnvKey() {
  if (process.env.ELEVENLABS_API_KEY?.trim()) {
    return process.env.ELEVENLABS_API_KEY.trim();
  }
  const envPath = resolve(process.cwd(), '.env.local');
  if (!existsSync(envPath)) return '';
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^ELEVENLABS_API_KEY=(.+)$/);
    if (match) return match[1].trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const API_KEY = loadEnvKey();
if (!API_KEY) {
  console.error('Missing ELEVENLABS_API_KEY in environment or .env.local');
  process.exit(1);
}

const FORCE = process.argv.includes('--force');

const ASSETS = [
  {
    out: 'public/audio/ambient/rain_loop.mp3',
    text: 'Heavy steady night rain hitting old glass classroom windows from inside a quiet dark room, atmospheric horror ambience',
    duration_seconds: 12,
    prompt_influence: 0.6,
    loop: true,
  },
  {
    out: 'public/audio/ambient/drone_loop.mp3',
    text: 'Subtle deep dark horror room tone drone, low eerie tension hum in an abandoned school building at midnight',
    duration_seconds: 12,
    prompt_influence: 0.5,
    loop: true,
  },
  {
    out: 'public/audio/ambient/car_rain_loop.mp3',
    text: 'Steady night rain drumming on a car roof and windshield from inside a moving car, low engine rumble and tires hissing on wet asphalt, muffled cabin ambience',
    duration_seconds: 12,
    prompt_influence: 0.6,
    loop: true,
  },
  {
    out: 'public/audio/ambient/condo_night_loop.mp3',
    text: 'Quiet high-rise Bangkok condominium room tone at night, soft distant air conditioner hum and faint refrigerator murmur with very distant muffled city rain outside sealed glass windows',
    duration_seconds: 12,
    prompt_influence: 0.55,
    loop: true,
  },
  {
    out: 'public/audio/sfx/radio_static.mp3',
    text: 'Old car radio being tuned between stations, swelling white noise static with a faint distorted broadcast voice fragment surfacing and fading',
    duration_seconds: 3.0,
    prompt_influence: 0.6,
    loop: false,
  },
  {
    out: 'public/audio/sfx/car_horn_distant.mp3',
    text: 'A single long car horn blaring far away on an empty highway at night, echoing and fading into silence',
    duration_seconds: 3.0,
    prompt_influence: 0.6,
    loop: false,
  },
  {
    out: 'public/audio/sfx/brakes_screech.mp3',
    text: 'Car tires locking and screeching on wet asphalt during a sudden emergency brake, short and tense',
    duration_seconds: 2.5,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/door_lock.mp3',
    text: 'Heavy metallic classroom door deadbolt latch snapping shut and locking on its own, crisp close-up foley',
    duration_seconds: 1.5,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/tape_click.mp3',
    text: 'Vintage analog cassette tape recorder mechanical play button clunk followed by faint magnetic tape hiss start',
    duration_seconds: 1.5,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/footsteps.mp3',
    text: 'Slow wet footsteps walking cautiously down a dark empty tiled school hallway and stopping outside a door',
    duration_seconds: 3.5,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/knock.mp3',
    text: 'Three slow deliberate eerie knocks on a frosted glass classroom door at night, tense horror foley',
    duration_seconds: 2.5,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/power_out.mp3',
    text: 'Fluorescent ceiling light buzzing briefly then electrical breaker snapping off into sudden silence',
    duration_seconds: 3.0,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/phone_buzz.mp3',
    text: 'Smartphone vibrating twice on a wooden desk in a dead silent dark room, muffled urgent buzz',
    duration_seconds: 2.2,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/heartbeat_spike.mp3',
    text: 'Sudden tense muffled human heartbeat thumping fast in panic, cinematic horror sound design',
    duration_seconds: 3.0,
    prompt_influence: 0.6,
    loop: false,
  },
  {
    out: 'public/audio/sfx/whisper_sting.mp3',
    text: 'Subtle chilling supernatural horror sting, cold eerie breathy shimmer fading into silence',
    duration_seconds: 3.0,
    prompt_influence: 0.5,
    loop: false,
  },
  {
    out: 'public/audio/sfx/intercom_buzz.mp3',
    text: 'Apartment building wall intercom buzzer ringing briefly then clicking open with faint electrical hum, realistic indoor foley',
    duration_seconds: 1.8,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/smart_lock_beep.mp3',
    text: 'Modern digital keypad smart door lock electronic confirmation beeps followed by a motorized deadbolt sliding, close-up indoor foley',
    duration_seconds: 1.5,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/door_creak.mp3',
    text: 'Slow eerie wooden door hinge creaking open in a silent dark room at night, tense horror foley',
    duration_seconds: 2.2,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/gps_chime.mp3',
    text: 'Car dashboard GPS navigation rerouting soft two-tone electronic notification chime inside a quiet vehicle cabin',
    duration_seconds: 1.4,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/flashlight_click.mp3',
    text: 'Tactile heavy metal tactical flashlight rubber tail-cap switch clicking on sharply in a quiet room, crisp close-up foley',
    duration_seconds: 0.8,
    prompt_influence: 0.75,
    loop: false,
  },
  {
    out: 'public/audio/sfx/teacup_clink.mp3',
    text: 'Porcelain teacup gently clinking down onto a ceramic saucer in a quiet room, subtle realistic foley',
    duration_seconds: 1.2,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/elevator_ding.mp3',
    text: 'Condominium hallway elevator arrival single clear brass bell ding followed by faint mechanical door slide',
    duration_seconds: 2.0,
    prompt_influence: 0.7,
    loop: false,
  },
  {
    out: 'public/audio/sfx/ending_sting_dark.mp3',
    text: 'Dark haunting cinematic thriller finale sting, deep bowed cello dissonance and low sub-bass swell fading into cold silence',
    duration_seconds: 4.0,
    prompt_influence: 0.6,
    loop: false,
  },
  {
    out: 'public/audio/sfx/ending_sting_relief.mp3',
    text: 'Subtle bittersweet cinematic thriller resolution chord, warm muted piano and soft airy pad slowly exhaling into dawn calm',
    duration_seconds: 4.0,
    prompt_influence: 0.6,
    loop: false,
  },
  {
    out: 'public/audio/sfx/crisis_alarm.mp3',
    text: 'Urgent low-frequency thriller crisis tension pulse alarm, muffled rhythmic electronic warning throb building adrenaline',
    duration_seconds: 2.5,
    prompt_influence: 0.65,
    loop: false,
  },
];

async function generateAsset(item) {
  const fullPath = resolve(process.cwd(), item.out);
  if (existsSync(fullPath) && !FORCE) {
    console.log(`SKIP (exists): ${item.out}`);
    return;
  }

  mkdirSync(dirname(fullPath), { recursive: true });

  const res = await fetch(
    'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
    {
      method: 'POST',
      headers: {
        'xi-api-key': API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: item.text,
        model_id: 'eleven_text_to_sound_v3',
        duration_seconds: item.duration_seconds,
        prompt_influence: item.prompt_influence,
        loop: item.loop,
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} for ${item.out}: ${errText}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(fullPath, buf);
  console.log(`OK (${(buf.byteLength / 1024).toFixed(1)} KB): ${item.out}`);
}

for (const item of ASSETS) {
  await generateAsset(item);
  await new Promise((r) => setTimeout(r, 450));
}

console.log('All ElevenLabs SFX v3 assets generated.');
