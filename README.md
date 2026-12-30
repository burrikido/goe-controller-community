# go-e Controller Community for Homey Pro

A lightweight, independent Homey SDK 3 integration for the **go-e Controller energy meter**, not the go-e Charger wallbox. Version 0.1.2; requires Homey Pro firmware >=12.4.5. No go-e cloud account, runtime dependency packages, access token, MQTT broker, or new hardware. Uses go-e's documented local HTTP API v2. This is an independent community test build, not affiliated with or supported by go-e or Athom. It is not published in the Homey App Store.

## Install

1. On the controller, ensure local HTTP API v2 is enabled in the go-e app's connection/API settings. Leave the existing charging and dynamic load balancing configuration alone. Keep the controller and Homey on mutually reachable private LANs; never expose the HTTP API to the public Internet.
2. Install Node.js (with npm), download and unzip the source ZIP. Open a terminal in the extracted `goe-controller-community` directory and run:
   ```sh
   npx --yes homey@4.6.6 app install
   ```
   If you are new to the Homey CLI, it may ask you to sign in to your Homey account and select your Homey. The controller does not need a go-e cloud login for this integration.
   Select the correct Homey if prompted. This installs the app, not any replacement charger firmware.
3. Homey app → Devices → + → go-e Controller Community → go-e Controller / Grid meter. Choose the discovered controller or enter its IPv4 address from your router or go-e network settings. The pairing test checks controller type, serial and valid grid power + counters. The app will reject a charger, duplicate serial, missing grid data or non-private address.
4. Open the device and wait for the first successful read. Additional measurements appear automatically as reported. In Advanced Settings, check the firmware and polling interval (10 seconds, range 5–300 seconds). A matching mDNS discovery result follows changes to the controller's DHCP address; a private IPv4 address is the fallback.
5. In Homey Energy, verify the device is listed as the cumulative meter and that **Tracks total home energy consumption** is enabled in device Energy settings. Ensure there is only one meter for the same incoming grid connection. Keep the existing standalone solar inverter and EV charger apps; do not add duplicate generating or charging devices for these controller category readings. Homey Energy derives total consumption using grid power and other energy devices.

If upgrading this community app, run the same install command with its existing app ID; no re-pairing necessary. Existing go-e Charger devices and their Flows are untouched. This app uses a distinct app ID, so a separate installation and pairing is required. Only one cumulative meter should be counted for each grid connection.

## Readings and accounting

- Native `measure_power`: signed grid watts, import positive/export negative.
- Native `meter_power.imported` / `meter_power.exported`: cumulative grid in/out counters, Wh divided by 1000 exactly once. Native SDK `energy.cumulative: true`, `cumulativeImportedCapability` and `cumulativeExportedCapability` are configured. Cumulative counter decreases are withheld rather than corrupting Energy history; if a physical meter was reset, inspect its counters before deciding how to restore history.
- Dedicated read-only auxiliary capabilities: actual house power, PV power, EV consumption, battery and relay/custom category powers and energy in/out **when reported/configured**, grid import and export magnitude, category L1/L2/L3/N currents, voltage sensor L1/L2/L3/N, individual CT currents, signed powers and power factors (up to six CTs). Uses category names, not an assumption that all users have the same slots. Optional categories with no readings or counter history are not fabricated. Unconfigured measurements are absent/unknown, genuine zero is valid.
- Firmware, Wi-Fi signal, uptime, restart count, brightness reading, tariff as reported by Controller, Modbus read/write counts where present. App settings → Controller diagnostics shows the last cached snapshot: category mappings/factors, raw Wh, all raw phase and CT measurements, CT phase/invert flags and optional external meter numeric data; no new API request. This is not a raw dump of configuration/secrets.
- Auxiliary fields use distinct capability base IDs (e.g. `measure_goe_power.solar`), so Energy does not count the same inverter or charger twice. Their values remain usable for Insights, Flows, and other apps/dashboard integrations. They are informational, not controller settings or charger controls.
- Flow cards: grid export crosses above/below a user-selected watt threshold, condition grid export is at least threshold. Threshold triggers require two consecutive valid samples; no startup/reconnect synthetic trigger. A disconnected/stale device refuses the custom condition. Built-in native grid measurement Flow cards also work. For real appliance automation use dwell time and hysteresis, not instant thresholds alone.

### Integration with other dashboards

Select the exact driver ID `homey:app:community.goe.controller:controller`. The app uses `measure_goe_power.home`, `measure_goe_power.solar`, `measure_goe_power.car`, `measure_goe_power.grid_import`, `measure_goe_power.grid_export`, `meter_power.imported`, `meter_power.exported`, and `goe_sample` (UTC ISO string of the last successful local sample). Validate availability and sample age before using these values. Energy counters are cumulative lifetime totals, not daily totals.

## API and security

`GET /api/status?filter=...` on port 80. The app retrieves only a fixed set of identified measurement/diagnostic keys, bounded to 64 KiB with a 6.5-second request deadline, two HTTP sockets, no redirects, no public IPs, no unrestricted status or API writes. One poll in flight with exponential backoff; only changed capability values are sent, plus sample timestamp. No external cloud requests. Serial checked each poll. The status/diagnostics page exposes numeric measurements and sensor mapping metadata, never Wi-Fi credentials, cloud keys or arbitrary raw device config. Never enable the API on a public-facing network.

Sources:
- [Official controller API](https://github.com/goecharger/go-eController-API)
- [HTTP API](https://github.com/goecharger/go-eController-API/blob/main/http-en.md)
- [Measurement keys](https://github.com/goecharger/go-eController-API/blob/main/apikeys-en.md)
- [Modbus units and energy directions](https://github.com/goecharger/go-eController-API/blob/main/modbus-en.md)
- [Homey Energy SDK](https://apps.developer.homey.app/the-basics/devices/energy)

## Tests and verification

`npm test`: transport, parsing, identity, grid direction, counters, optional fields, sensor maps, case of category positions changing, native manifest, synthetic lifecycle and Flow crossings, stale reads and counter rollback.
`npx --yes homey@4.6.6 app validate --level=publish`: SDK manifest and assets validator, not a marketplace submission.

Controller API firmware 1.5.0 has been tested with the personal predecessor. Fixture tests use synthetic representative values and identifiers. The predecessor version 0.1.1 was installed and paired successfully on a real Homey Pro (13.5.3) to a Controller 1.5.0. All 50 reported capabilities were present; Homey's Energy live report listed the device as type cumulative, includedInTotal true. The full exact capability IDs are declared in the driver manifest because Homey rejects undeclared dynamic sub-capability IDs. New pairing selects only reported capabilities, while existing devices add new reported capabilities without deleting them.

## Visual assets and distribution

Original independently drawn energy-meter illustrations are included. No manufacturer logos, website icon files, photographs, or proprietary artwork are bundled. The go-e name is used descriptively to identify compatible hardware. This build is intended for community testing and installation; no marketplace publication or affiliation is implied. Homey shares base capability icons with their sub-capabilities.

The distribution contains no actual household device IDs, serial number, credentials, API tokens, LAN addresses or runtime configuration. Each installation discovers or enters its own controller's private address. Examples and fixture readings are synthetic.
