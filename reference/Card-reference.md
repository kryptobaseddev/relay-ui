# Relay card reference

The 42 components below use four size presets. 23 card types can issue device commands. The remaining 19 consume data and support inspection. The same component renders the wireframe and the finished preview.

## Size conventions

| Layout | Reference box | Priority |
| --- | --- | --- |
| Small | 206 × 112 px | Identity, essential state and a shortcut to details. |
| Compact | 262 × 168 px | Primary value with the most useful control or a condensed chart. |
| Medium | 330 × 232 px | Full control surface or visualization with context and units. |
| Large | 480 × 300 px | Full surface plus supporting telemetry, secondary controls or configuration. |

Reference dimensions exclude the caption. Grid cells can stretch or shrink. Compact and Small may hide secondary actions. Open a card name to compare it at every size.

## Reading a contract

The API below is a proposed adapter boundary. Every read returns a full snapshot. Every accepted command returns a newer snapshot. Actions take the new value of one field in an args object. A dash under Action denotes a read-only field. Each sample command starts from revision 0. Create a fresh request ID and use the latest revision before a real write.

Check the transport guide for reconnection, error handling and device authorization. The JSON export contains the full set of example envelopes.

## PIN protection

Every card accepts a secure flag. Door lock and Alarm panel start protected. The owner controls these flags and retry policy. PINs are personal 4, 6 or 8 digit strings. Three unsuccessful checks cause a 30-second cooldown by default. Use the access guide for user management, event tracking, connection rules and options.

## Index

| Category | Components |
| --- | --- |
| Basic controls | Binary switch, Range slider, Counter, Numeric input, Segmented tabs |
| Climate | Thermostat, Fan speed, Humidity gauge, Air quality |
| Lighting | Dimmable light, Color temperature, Scene selector |
| Energy | Power monitor, Solar production, Battery level, Smart outlet |
| Storage & NAS | Storage capacity, Drive health, Backup job, Volume meters |
| Network | Network traffic, Switch ports, Router status, Wi-Fi access, Latency chart |
| Security | Camera feed, Alarm panel, Door lock, Contact sensor, Motion timeline |
| Media | Media player, Volume control, Input selector |
| Requests & tasks | Request approval, Download progress, Job queue, Checklist |
| Diagnostics | CPU utilization, Memory ring, Temperature history, Service status, Event list |

## Basic controls

### Binary switch · `toggle`

Switch a two-state relay. The command carries the desired state, so a repeated value is unambiguous.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| State | Switch | Relay status | Device and location |

`GET /api/entities/toggle` and `POST /api/entities/toggle/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Relay enabled | true / false | `setPower` |
| `channel` | `string` | Relay channel | 1–128 characters | — |
| `location` | `string` | Location | 1–128 characters | — |
| `type` | `string` | Output type | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": false,
    "channel": "Relay 03",
    "location": "Garden",
    "type": "Dry contact"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":true},"expectedRevision":0,"requestId":"example-toggle-on"}
]
```

### Range slider · `slider`

Move a cover to a percent-open position. Presets offer fully open, halfway and closed positions.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Position | Range | Presets | Location and mechanism |

`GET /api/entities/slider` and `POST /api/entities/slider/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `value` | `number` | Opening | 0–100 % · step 1 | `setPosition` |
| `location` | `string` | Window location | 1–128 characters | — |
| `kind` | `string` | Blind style | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "value": 65,
    "location": "Bedroom",
    "kind": "Roller"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPosition","args":{"value":66},"expectedRevision":0,"requestId":"example-slider-value"}
]
```

### Counter · `counter`

Increment or decrement the number of guests. Reset the count to zero when the room is empty.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Count | Stepper | Reset | Limit and room |

`GET /api/entities/counter` and `POST /api/entities/counter/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `value` | `number` | Current occupants | 0–30 people · step 1 | `setCount` |
| `area` | `string` | Monitored room | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "value": 6,
    "area": "Studio"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setCount","args":{"value":7},"expectedRevision":0,"requestId":"example-counter-value"}
]
```

### Numeric input · `number`

Enter a whole number and commit with Apply or Enter. Invalid values stay local until corrected.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Duration | Number entry | Validation range | Zone and frequency |

`GET /api/entities/number` and `POST /api/entities/number/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `value` | `number` | Duration | 1–120 min · step 1 | `setDuration` |
| `area` | `string` | Watering zone | 1–128 characters | — |
| `frequency` | `string` | Run frequency | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "value": 15,
    "area": "Front beds",
    "frequency": "Daily"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setDuration","args":{"value":16},"expectedRevision":0,"requestId":"example-number-value"}
]
```

### Segmented tabs · `tabs`

Choose exactly one occupancy preset. The panel explains which automation policy will apply.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Mode | Segmented control | Policy | Scope and origin |

`GET /api/entities/tabs` and `POST /api/entities/tabs/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `mode` | `string` | Selected policy | Home / Away / Sleep | `setMode` |
| `area` | `string` | Area affected | 1–128 characters | — |
| `origin` | `string` | Policy source | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "mode": "Home",
    "area": "Whole house",
    "origin": "Manual"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setMode","args":{"mode":"Away"},"expectedRevision":0,"requestId":"example-tabs-mode"}
]
```

## Climate

### Thermostat · `thermostat`

Adjust a single HVAC setpoint in one-degree steps. The mode control switches between heating, cooling, automatic and idle operation.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Target | Adjust target | Dial and mode | Indoor temperature and fan |

`GET /api/entities/thermostat` and `POST /api/entities/thermostat/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `target` | `number` | Desired temperature | 60–86 °F · step 1 | `setTarget` |
| `current` | `number` | Measured room temperature | -40–150 °F · step 0.1 | — |
| `mode` | `string` | HVAC mode | Cool / Heat / Auto / Off | `setMode` |
| `fan` | `string` | Fan behavior | Auto / On | `setFan` |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "target": 72,
    "current": 74,
    "mode": "Cool",
    "fan": "Auto"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setTarget","args":{"target":73},"expectedRevision":0,"requestId":"example-thermostat-target"},
  {"action":"setMode","args":{"mode":"Heat"},"expectedRevision":0,"requestId":"example-thermostat-mode"},
  {"action":"setFan","args":{"fan":"On"},"expectedRevision":0,"requestId":"example-thermostat-fan"}
]
```

### Fan speed · `fan`

Turn a ceiling fan on and select one of three speeds. Switching off keeps the speed preset.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Power | Speed selector | Fan speed | Direction |

`GET /api/entities/fan` and `POST /api/entities/fan/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Power state | true / false | `setPower` |
| `speed` | `string` | Speed preset | Low / Medium / High | `setSpeed` |
| `direction` | `string` | Rotation | Forward / Reverse | `setDirection` |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": true,
    "speed": "Medium",
    "direction": "Forward"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":false},"expectedRevision":0,"requestId":"example-fan-on"},
  {"action":"setSpeed","args":{"speed":"Low"},"expectedRevision":0,"requestId":"example-fan-speed"},
  {"action":"setDirection","args":{"direction":"Reverse"},"expectedRevision":0,"requestId":"example-fan-direction"}
]
```

### Humidity gauge · `humidity`

Monitor relative humidity against a target band. Readings outside the band are flagged.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Reading | Band marker | Target limits | Sensor and temperature |

`GET /api/entities/humidity` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `value` | `number` | Relative humidity | 0–100 % · step 1 | — |
| `low` | `number` | Lower target | 0–100 % · step 1 | — |
| `high` | `number` | Upper target | 0–100 % · step 1 | — |
| `temp` | `number` | Ambient temperature | -50–150 °F · step 1 | — |
| `sensor` | `string` | Sensor location | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "value": 63,
    "low": 50,
    "high": 75,
    "temp": 78,
    "sensor": "Canopy"
  }
}
```

### Air quality · `air`

Compare a sensor index with three display bands. The demo groups values into good, moderate and high.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Index | Band marker | Band labels | Particulate and CO₂ levels |

`GET /api/entities/air` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `value` | `number` | Air quality index | 0–500 AQI · step 1 | — |
| `dust` | `number` | PM2.5 concentration | 0–10000 µg/m³ · step 1 | — |
| `co2` | `number` | CO₂ concentration | 0–50000 ppm · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "value": 36,
    "dust": 9,
    "co2": 458
  }
}
```

## Lighting

### Dimmable light · `light`

Switch a light group on or off, dim it, or choose a color. The last nonzero brightness is restored when switching back on.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Power | Brightness | Color swatches | Exact color and level |

`GET /api/entities/light` and `POST /api/entities/light/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Power state | true / false | `setPower` |
| `brightness` | `number` | Stored dimmer level | 1–100 % · step 1 | `setBrightness` |
| `color` | `string` | Six-digit hex color | #RRGGBB | `setColor` |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": true,
    "brightness": 80,
    "color": "#ffbd60"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":false},"expectedRevision":0,"requestId":"example-light-on"},
  {"action":"setBrightness","args":{"brightness":81},"expectedRevision":0,"requestId":"example-light-brightness"},
  {"action":"setColor","args":{"color":"#95a7ff"},"expectedRevision":0,"requestId":"example-light-color"}
]
```

### Color temperature · `warmth`

Tune the lamp from warm amber to cool daylight. Switching off preserves the current temperature.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Temperature | Warmth slider | Warm and cool limits | Power and location |

`GET /api/entities/warmth` and `POST /api/entities/warmth/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Power state | true / false | `setPower` |
| `value` | `number` | Correlated color temperature | 2200–6500 K · step 100 | `setTemperature` |
| `room` | `string` | Lamp location | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": true,
    "value": 3400,
    "room": "Study"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":false},"expectedRevision":0,"requestId":"example-warmth-on"},
  {"action":"setTemperature","args":{"value":3500},"expectedRevision":0,"requestId":"example-warmth-value"}
]
```

### Scene selector · `scenes`

Recall a named lighting preset for a group of fixtures. The selected preset remains highlighted.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Scene | Preset picker | Icon grid | Group size and area |

`GET /api/entities/scenes` and `POST /api/entities/scenes/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `scene` | `string` | Active scene | Focus / Sunset / Movie / Night | `recall` |
| `count` | `number` | Lights in group | 1–100 · step 1 | — |
| `area` | `string` | Target area | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "scene": "Sunset",
    "count": 6,
    "area": "Downstairs"
  }
}
```

**Independent command examples**

```json
[
  {"action":"recall","args":{"scene":"Focus"},"expectedRevision":0,"requestId":"example-scenes-scene"}
]
```

## Energy

### Power monitor · `power`

Read instantaneous demand with a time-series area chart. Compare with the previous period. The time selector changes the visible window.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Current load | Trend | History and range | Peak and average |

`GET /api/entities/power` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `history` | `number[]` | 24-hour demand · oldest first, evenly spaced | 41 samples · kW | — |
| `change` | `number` | Change vs. previous 24 hours | -100–1000 % · step 0.1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "history": [0.7, 0.75, 0.63, 0.9, 1.25, 1.03, 1.31, 1.15, 1.8, 1.66, 1.92, 2.5, 2.12, 2.28, 1.58, 1.72, 1.41, 1.55, 1.34, 1.67, 1.89, 1.67, 2.24, 2.15, 2.64, 3.15, 2.95, 3.5, 3.31, 2.56, 2.91, 2.39, 2.2, 2.17, 1.85, 2.35, 2.19, 2.51, 2.27, 2.58, 2.48],
    "change": -12.4
  }
}
```

### Solar production · `solar`

Compare hourly production totals in a column chart. Each bar is one interval of energy generation.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Daily yield | Hourly bars | Time axis | Peak and panel count |

`GET /api/entities/solar` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `hourly` | `number[]` | Hourly generation from 06:00 · oldest first, evenly spaced | 15 samples · kWh | — |
| `panels` | `number` | Panel count | 1–1000 · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "hourly": [0.1, 0.5, 1.2, 2.3, 2.9, 4.2, 4.6, 4.3, 3.8, 3.2, 2.1, 1.6, 0.9, 0.4, 0.1],
    "panels": 14
  }
}
```

### Battery level · `battery`

Read remaining charge, power direction and available energy. Charge is divided into ten segments.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Charge | Segmented meter | Direction and rate | Capacity and energy |

`GET /api/entities/battery` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `level` | `number` | Available charge | 0–100 % · step 1 | — |
| `status` | `string` | Power direction | Charging / Idle / Discharging | — |
| `rate` | `number` | Power magnitude | 0–1000 kW · step 0.1 | — |
| `capacity` | `number` | Usable capacity | 0.1–10000 kWh · step 0.1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "level": 78,
    "status": "Charging",
    "rate": 2.2,
    "capacity": 13.5
  }
}
```

### Smart outlet · `outlet`

Switch a metered outlet and compare active power with the energy already consumed today.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Power state | Switch | Load and daily energy | Location and rating |

`GET /api/entities/outlet` and `POST /api/entities/outlet/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Power state | true / false | `setPower` |
| `load` | `number` | Demand when powered | 0–5000 W · step 1 | — |
| `today` | `number` | Energy used today | 0–1000 kWh · step 0.1 | — |
| `area` | `string` | Outlet location | 1–128 characters | — |
| `rating` | `string` | Outlet rating | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": true,
    "load": 138,
    "today": 1.4,
    "area": "Office",
    "rating": "15 A"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":false},"expectedRevision":0,"requestId":"example-outlet-on"}
]
```

## Storage & NAS

### Storage capacity · `storage`

Compare used and free space on a storage pool. Each colored section represents one workload, proportional to the total capacity.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Used space | Allocation bar | Category legend | Free space and utilization |

`GET /api/entities/storage` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `capacity` | `number` | Usable pool capacity | 0.1–10000 TB · step 0.1 | — |
| `media` | `number` | Movies, music and photos | 0–10000 TB · step 0.1 | — |
| `backups` | `number` | Backup snapshots | 0–10000 TB · step 0.1 | — |
| `other` | `number` | Other files | 0–10000 TB · step 0.1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "capacity": 12,
    "media": 4.2,
    "backups": 2.4,
    "other": 1.8
  }
}
```

### Drive health · `raid`

Spot a degraded disk in a four-bay pool. Select a bay for its health and temperature reading.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Health | Bay strip | Drive telemetry | RAID and capacity |

`GET /api/entities/raid` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `temps` | `number[]` | Temperature for bays 1–4 | 4 samples · °C | — |
| `health` | `number[]` | Health per bay, warning below 90 | 4 samples · % | — |
| `raid` | `string` | Array layout | 1–128 characters | — |
| `capacity` | `string` | Raw drives | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "temps": [35, 34, 38, 36],
    "health": [99, 98, 96, 98],
    "raid": "RAID 5",
    "capacity": "4 × 8 TB"
  }
}
```

### Backup job · `backup`

Run a backup immediately or pause and resume the current job. Progress completes in the simulator.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Status | Run or pause | Destination and progress | Schedule and scope |

`GET /api/entities/backup` and `POST /api/entities/backup/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `running` | `boolean` | Job executing | true / false | `setRunning` |
| `progress` | `number` | Completion | 0–100 % · step 1 | — |
| `destination` | `string` | Backup target | 1–128 characters | — |
| `schedule` | `string` | Next scheduled time | 1–128 characters | — |
| `scope` | `string` | Backup source | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "running": false,
    "progress": 100,
    "destination": "Vault 02",
    "schedule": "02:00 daily",
    "scope": "Home folder"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setRunning","args":{"running":true},"expectedRevision":0,"requestId":"example-backup-running"}
]
```

### Volume meters · `volumes`

Compare utilization across three logical volumes on the same percent scale.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Highest usage | Bar comparison | Labeled volumes | Pool and redundancy |

`GET /api/entities/volumes` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `usage` | `number[]` | Used space in Media, Archive and Shared | 3 samples · % | — |
| `pool` | `string` | Storage pool | 1–128 characters | — |
| `parity` | `string` | Redundancy mode | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "usage": [78, 46, 29],
    "pool": "Pool A",
    "parity": "Mirrored"
  }
}
```

## Network

### Network traffic · `traffic`

Compare receive and transmit rates on a shared time axis. Both series use the same vertical scale.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Downlink | Dual trace | Directional rates and range | Peak rates |

`GET /api/entities/traffic` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `down` | `number[]` | 24-hour downlink · oldest first, evenly spaced | 30 samples · Mbps | — |
| `up` | `number[]` | 24-hour uplink · oldest first, evenly spaced | 30 samples · Mbps | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "down": [36, 42, 32, 68, 57, 82, 60, 39, 48, 39, 86, 92, 75, 82, 56, 58, 90, 75, 105, 117, 98, 67, 74, 123, 116, 92, 100, 82, 94, 86.4],
    "up": [11, 17, 12, 28, 34, 24, 20, 17, 12, 18, 31, 26, 21, 16, 27, 29, 16, 33, 40, 31, 29, 25, 18, 15, 22, 29, 17, 21, 13, 18.2]
  }
}
```

### Switch ports · `switch`

Check an eight-port switch at a glance. Select a port to inspect its negotiated link speed and link state.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Active links | Port map | Selected link | Power budget and model |

`GET /api/entities/switch` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `ports` | `number[]` | Ports 1–8, zero indicates no link | 8 samples · Mbps | — |
| `watts` | `number` | PoE load | 0–1000 W · step 1 | — |
| `model` | `string` | Device model | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "ports": [1000, 1000, 0, 100, 1000, 0, 1000, 2500],
    "watts": 36,
    "model": "Core 8 PoE"
  }
}
```

### Router status · `router`

Review uplink health, connected devices, network address and router uptime.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Link state | Client count | Address and uptime | Provider and firmware |

`GET /api/entities/router` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `online` | `boolean` | WAN reachability | true / false | — |
| `clients` | `number` | Client count | 0–10000 · step 1 | — |
| `ip` | `string` | LAN address | 1–128 characters | — |
| `uptime` | `string` | Time since boot | 1–128 characters | — |
| `isp` | `string` | Access technology | 1–128 characters | — |
| `firmware` | `string` | Software version | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "online": true,
    "clients": 24,
    "ip": "192.168.1.1",
    "uptime": "18d 4h",
    "isp": "Fiber",
    "firmware": "3.2.7"
  }
}
```

### Wi-Fi access · `wifi`

Toggle the guest network without revealing credentials. See the current radio and connected client count.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Access | Enable switch | SSID and clients | Band and isolation |

`GET /api/entities/wifi` and `POST /api/entities/wifi/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Power state | true / false | `setPower` |
| `ssid` | `string` | Network name | 1–128 characters | — |
| `clients` | `number` | Clients while active | 0–1000 · step 1 | — |
| `band` | `string` | Radio band | 1–128 characters | — |
| `isolated` | `boolean` | Separate guest traffic | true / false | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": true,
    "ssid": "Relay Guest",
    "clients": 3,
    "band": "5 GHz",
    "isolated": true
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":false},"expectedRevision":0,"requestId":"example-wifi-on"}
]
```

### Latency chart · `latency`

Look for response-time spikes in recent measurements. The chart window can be narrowed without sending a device command.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Last ping | Sparkline | History and range | Jitter and loss |

`GET /api/entities/latency` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `history` | `number[]` | 24-hour ping · oldest first, evenly spaced | 28 samples · ms | — |
| `loss` | `number` | Packet loss | 0–100 % · step 1 | — |
| `jitter` | `number` | Observed jitter | 0–1000 ms · step 0.1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "history": [13, 12, 15, 9, 16, 13, 12, 17, 15, 22, 18, 15, 11, 12, 18, 42, 14, 13, 11, 10, 15, 18, 15, 13, 12, 13, 16, 12],
    "loss": 0,
    "jitter": 2.3
  }
}
```

## Security

### Camera feed · `camera`

Preview a camera with a privacy shutter. The simulator uses an original still image. Expand for inspection or switch privacy on to hide the frame.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds and each change needs another PIN check.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Feed state | Thumbnail | Full frame and privacy | Resolution and motion |

`GET /api/entities/camera` and `POST /api/entities/camera/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `privacy` | `boolean` | Hide the camera feed | true / false | `setPrivacy` |
| `motion` | `boolean` | Latest motion flag | true / false | — |
| `resolution` | `string` | Frame resolution | 1–128 characters | — |
| `frame` | `string` | demo:porch or a site path ending in .png, .jpg or .webp | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "privacy": false,
    "motion": false,
    "resolution": "1080p",
    "frame": "demo:porch"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPrivacy","args":{"privacy":true},"expectedRevision":0,"requestId":"example-camera-privacy"}
]
```

### Alarm panel · `alarm`

Set home or away protection, or disarm the system. Use a PIN to confirm arming or disarming. Unsecured mode uses inline confirmation.

**Secure** On by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Mode | Change mode | Protection status | Zone count and location |

`GET /api/entities/alarm` and `POST /api/entities/alarm/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `mode` | `string` | Protection mode | Home / Away / Disarmed | `setMode` |
| `zones` | `number` | Monitored zones | 1–100 · step 1 | — |
| `area` | `string` | Alarm partition | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "mode": "Home",
    "zones": 8,
    "area": "Main house"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setMode","args":{"mode":"Away"},"expectedRevision":0,"requestId":"example-alarm-mode"}
]
```

### Door lock · `lock`

Check the bolt and confirm locking or unlocking with a PIN. When security is off, use inline confirmation.

**Secure** On by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Bolt | Lock action | Verification | Battery and location |

`GET /api/entities/lock` and `POST /api/entities/lock/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `locked` | `boolean` | Bolt engaged | true / false | `setLocked` |
| `battery` | `number` | Lock battery | 0–100 % · step 1 | — |
| `area` | `string` | Door location | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "locked": true,
    "battery": 89,
    "area": "Entry"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setLocked","args":{"locked":false},"expectedRevision":0,"requestId":"example-lock-locked"}
]
```

### Contact sensor · `contact`

Show the open or closed state of an entry contact and how long it has been in that state.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Contact | State duration | Last transition | Signal and battery |

`GET /api/entities/contact` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `open` | `boolean` | Contact is open | true / false | — |
| `since` | `string` | Time of last transition | 1–128 characters | — |
| `duration` | `string` | Current state duration | 1–128 characters | — |
| `signal` | `number` | Radio level | -130–0 dBm · step 1 | — |
| `battery` | `number` | Battery remaining | 0–100 % · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "open": false,
    "since": "8:24 AM",
    "duration": "2h 18m",
    "signal": -58,
    "battery": 81
  }
}
```

### Motion timeline · `motion`

Review movement across twelve five-minute intervals. Brighter blocks indicate more detections.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Presence | Activity strip | Last detection | Battery and interval |

`GET /api/entities/motion` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `detected` | `boolean` | Motion now | true / false | — |
| `events` | `number[]` | Detections in five-minute buckets · oldest first, evenly spaced | 12 samples · events | — |
| `last` | `string` | Latest detection | 1–128 characters | — |
| `battery` | `number` | Battery remaining | 0–100 % · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "detected": false,
    "events": [0, 2, 3, 1, 0, 0, 5, 2, 1, 0, 0, 0],
    "last": "18 min ago",
    "battery": 95
  }
}
```

## Media

### Media player · `player`

Control the selected speaker, seek within a track and step through a sample queue. Playback advances a simulated clock with no audio output.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Track | Transport | Artwork and seek | Volume and zone |

`GET /api/entities/player` and `POST /api/entities/player/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `track` | `string` | Selected item in the demo queue | Afterglow / Tidal Glass | `selectTrack` |
| `playing` | `boolean` | Transport running | true / false | `setPlaying` |
| `elapsed` | `number` | Playhead | 0–228 s · step 1 | `seek` |
| `volume` | `number` | Output level | 0–100 % · step 1 | `setVolume` |
| `zone` | `string` | Speaker group | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "track": "Afterglow",
    "playing": true,
    "elapsed": 83,
    "volume": 54,
    "zone": "Living room"
  }
}
```

**Independent command examples**

```json
[
  {"action":"selectTrack","args":{"track":"Tidal Glass"},"expectedRevision":0,"requestId":"example-player-track"},
  {"action":"setPlaying","args":{"playing":false},"expectedRevision":0,"requestId":"example-player-playing"},
  {"action":"seek","args":{"elapsed":84},"expectedRevision":0,"requestId":"example-player-elapsed"},
  {"action":"setVolume","args":{"volume":55},"expectedRevision":0,"requestId":"example-player-volume"}
]
```

### Volume control · `volume`

Adjust volume or mute the output without changing its stored level.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Volume | Level | Mute and range | Source and speaker group |

`GET /api/entities/volume` and `POST /api/entities/volume/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `volume` | `number` | Volume level | 0–100 % · step 1 | `setVolume` |
| `muted` | `boolean` | Silence output | true / false | `setMuted` |
| `source` | `string` | Active source | 1–128 characters | — |
| `group` | `string` | Speaker group | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "volume": 46,
    "muted": false,
    "source": "Radio",
    "group": "Kitchen"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setVolume","args":{"volume":47},"expectedRevision":0,"requestId":"example-volume-volume"},
  {"action":"setMuted","args":{"muted":true},"expectedRevision":0,"requestId":"example-volume-muted"}
]
```

### Input selector · `source`

Switch entertainment sources or power down the display. Inputs remain selectable when powered on.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Source | Input picker | Display state | Resolution and sound |

`GET /api/entities/source` and `POST /api/entities/source/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `on` | `boolean` | Power state | true / false | `setPower` |
| `source` | `string` | Input port | HDMI 1 / HDMI 2 / Apps | `setSource` |
| `resolution` | `string` | Resolution | 1–128 characters | — |
| `audio` | `string` | Audio output | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "on": true,
    "source": "HDMI 1",
    "resolution": "3840 × 2160",
    "audio": "Soundbar"
  }
}
```

**Independent command examples**

```json
[
  {"action":"setPower","args":{"on":false},"expectedRevision":0,"requestId":"example-source-on"},
  {"action":"setSource","args":{"source":"HDMI 2"},"expectedRevision":0,"requestId":"example-source-source"}
]
```

## Requests & tasks

### Request approval · `request`

Review a pending request and approve or deny it once. Reset the sample in the inspector to repeat the flow.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Decision | Decision controls | Item and requester | Request ID and format |

`GET /api/entities/request` and `POST /api/entities/request/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `item` | `string` | Requested movie | 1–128 characters | — |
| `by` | `string` | Requester | 1–128 characters | — |
| `decision` | `string` | Review status | Pending / Approved / Denied | `decide` |
| `ref` | `string` | Request reference | 1–128 characters | — |
| `format` | `string` | Requested quality | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "item": "Beyond Orion",
    "by": "Alex Morgan",
    "decision": "Pending",
    "ref": "REQ-241",
    "format": "4K UHD"
  }
}
```

**Independent command examples**

```json
[
  {"action":"decide","args":{"decision":"Approved"},"expectedRevision":0,"requestId":"example-request-decision"}
]
```

### Download progress · `download`

Track a transfer, pause or resume it, and see the estimated time remaining. The simulator advances locally while running.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Completion | Progress and pause | Transfer rate and ETA | Transferred and total |

`GET /api/entities/download` and `POST /api/entities/download/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `file` | `string` | File name | 1–128 characters | — |
| `running` | `boolean` | Transfer active | true / false | `setRunning` |
| `progress` | `number` | Transfer completion | 0–100 % · step 1 | — |
| `rate` | `number` | Running rate | 0.1–10000 MB/s · step 0.1 | — |
| `total` | `number` | Total file size | 0.1–100000 GB · step 0.1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "file": "Studio archive.zip",
    "running": true,
    "progress": 64,
    "rate": 18.5,
    "total": 128
  }
}
```

**Independent command examples**

```json
[
  {"action":"setRunning","args":{"running":false},"expectedRevision":0,"requestId":"example-download-running"}
]
```

### Job queue · `queue`

Pause or resume a group of jobs. The active job and two waiting items are listed in processing order.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Run state | Active job | Ordered backlog | Throughput and workers |

`GET /api/entities/queue` and `POST /api/entities/queue/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `running` | `boolean` | Worker queue enabled | true / false | `setRunning` |
| `first` | `string` | First job | 1–128 characters | — |
| `second` | `string` | Second job | 1–128 characters | — |
| `third` | `string` | Third job | 1–128 characters | — |
| `workers` | `number` | Active workers when running | 1–64 · step 1 | — |
| `rate` | `number` | Usual throughput | 0–1000 jobs/h · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "running": true,
    "first": "Index library",
    "second": "Build previews",
    "third": "Sync metadata",
    "workers": 2,
    "rate": 16
  }
}
```

**Independent command examples**

```json
[
  {"action":"setRunning","args":{"running":false},"expectedRevision":0,"requestId":"example-queue-running"}
]
```

### Checklist · `task`

Complete individual steps of a routine. Progress is derived from the three checkboxes.

**Secure** Off by default. When enabled, a PIN confirms each change.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Completed count | Progress | Interactive steps | Owner and due date |

`GET /api/entities/task` and `POST /api/entities/task/commands`

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `disks` | `boolean` | Check disks | true / false | `checkDisks` |
| `firmware` | `boolean` | Review firmware | true / false | `checkFirmware` |
| `logs` | `boolean` | Export logs | true / false | `checkLogs` |
| `owner` | `string` | Task owner | 1–128 characters | — |
| `due` | `string` | Due date | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "disks": true,
    "firmware": false,
    "logs": false,
    "owner": "Sam",
    "due": "Friday"
  }
}
```

**Independent command examples**

```json
[
  {"action":"checkDisks","args":{"disks":false},"expectedRevision":0,"requestId":"example-task-disks"},
  {"action":"checkFirmware","args":{"firmware":true},"expectedRevision":0,"requestId":"example-task-firmware"},
  {"action":"checkLogs","args":{"logs":true},"expectedRevision":0,"requestId":"example-task-logs"}
]
```

## Diagnostics

### CPU utilization · `cpu`

Inspect utilization across CPU cores. Bars compare individual cores, with the mean shown as the headline value.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Average | Core bars | Core labels | Clock and temperature |

`GET /api/entities/cpu` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `cores` | `number[]` | Core utilization by index · oldest first, evenly spaced | 8 samples · % | — |
| `clock` | `number` | Clock speed | 0–10 GHz · step 0.1 | — |
| `temp` | `number` | Package temperature | -40–150 °C · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "cores": [28, 56, 39, 82, 67, 33, 25, 54],
    "clock": 3.6,
    "temp": 58
  }
}
```

### Memory ring · `memory`

Compare allocated and available memory with a proportional ring and exact values.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Percent | Used memory | Ring and legend | Capacity and swap |

`GET /api/entities/memory` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `used` | `number` | Allocated RAM | 0–10000 GB · step 0.1 | — |
| `total` | `number` | Physical RAM | 0.1–10000 GB · step 0.1 | — |
| `swap` | `number` | Swap usage | 0–10000 GB · step 0.1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "used": 10.4,
    "total": 16,
    "swap": 0.4
  }
}
```

### Temperature history · `thermal`

Track thermal excursions using a line chart with an adjustable time window. A warning appears at the configured limit.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Temperature | Sparkline | Alarm limit and history | Minimum and maximum |

`GET /api/entities/thermal` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `history` | `number[]` | 24-hour telemetry · oldest first, evenly spaced | 24 samples · °C | — |
| `limit` | `number` | Alert threshold | 1–120 °C · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "history": [33, 34, 36, 34, 32, 33, 38, 39, 36, 37, 37, 42, 38, 35, 38, 39, 41, 45, 44, 40, 39, 37, 40, 39],
    "limit": 48
  }
}
```

### Service status · `health`

Scan independent service checks. The summary counts passing checks and flags a degraded service.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Passing count | Health summary | Service checks | Host and poll period |

`GET /api/entities/health` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `api` | `boolean` | Hub API available | true / false | — |
| `index` | `boolean` | Indexer available | true / false | — |
| `sync` | `boolean` | Sync available | true / false | — |
| `host` | `string` | Gateway host | 1–128 characters | — |
| `period` | `number` | Check interval | 1–3600 s · step 1 | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "api": true,
    "index": true,
    "sync": false,
    "host": "hub.local",
    "period": 30
  }
}
```

### Event list · `logs`

Inspect recent messages from a hub. The most recent item is listed first. The event log in the main navigation separately traces simulator commands.

**Secure** Off by default. When enabled, a PIN unlocks the view for 60 seconds.

| Small | Compact | Medium | Large |
| --- | --- | --- | --- |
| Last event | Recent messages | Event feed | Source and retention |

`GET /api/entities/logs` · read only

| Field | Type | Meaning | Limits or units | Action |
| --- | --- | --- | --- | --- |
| `first` | `string` | Newest entry | 1–128 characters | — |
| `second` | `string` | Previous entry | 1–128 characters | — |
| `third` | `string` | Oldest entry | 1–128 characters | — |
| `source` | `string` | Log origin | 1–128 characters | — |
| `retention` | `string` | Retention period | 1–128 characters | — |

**Snapshot**

```json
{
  "revision": 0,
  "at": "2026-01-01T12:00:00.000Z",
  "state": {
    "first": "Backup completed",
    "second": "Camera reconnected",
    "third": "Client joined Wi-Fi",
    "source": "Hub 01",
    "retention": "7 days"
  }
}
```
