Build an IoT system diagram for a "smart gravid ovitrap", an ESP32-based mosquito trap that detects Aedes activity and sends readings to Google Cloud. Show the sensors, actuators, their connections to the microcontroller, and the network path to the cloud and dashboard. Label every component with its purpose.

EDGE NODE: ESP32-S3 microcontroller (e.g. Maker Feather S3), powered from a 5 V USB supply or power bank. It samples the sensors, runs an FFT and a small classifier on each insect signal, and sends reports over Wi-Fi.

SENSORS
1. IR LED (emitter), across the sensing tunnel. Purpose: shines a steady infrared beam across the 15 mm entrance tunnel. Connection: 5 V through a current-limiting resistor (optionally switched by a GPIO through a transistor).
2. Photodiode (BPW34-type) with transimpedance amplifier and 80-1500 Hz band-pass filter, opposite the IR LED. Purpose: detects the flicker caused by a passing insect's wings, which gives the wingbeat frequency used to classify each entry as likely Aedes, other mosquito or non-mosquito. Connection: amplifier output to an ESP32 ADC1 analog pin (e.g. GPIO4), sampled at 4-8 kHz. Alternative: MCP3008 SPI ADC.
3. BME280 temperature and humidity sensor. Purpose: Aedes activity and egg-laying depend on temperature and humidity, and wingbeat frequency shifts with temperature, so the temperature is also an input to the classifier. Connection: I2C (SDA e.g. GPIO8, SCL e.g. GPIO9), 3.3 V.
4. Water-level sensor (float switch or capacitive probe). Purpose: warns when the water evaporates (the trap stops attracting mosquitoes) and flags maintenance, because an untended container can become a breeding site. Connection: digital input with pull-up (e.g. GPIO5).
5. Optional: ESP32-CAM. Purpose: photographs the egg paddle for egg counting (stretch feature). Connection: separate Wi-Fi device sending images to the cloud.

ACTUATORS AND INDICATORS
6. 5 V fan through an N-channel MOSFET (with flyback diode). Purpose: draws insects from the trap through the sensing tunnel into the holding chamber. Duty cycle set by the trap mode. Connection: GPIO e.g. GPIO14 to the MOSFET gate.
7. Green, amber and red LEDs, each with a resistor. Purpose: show the trap mode (green = Normal, amber = Watch, red = Alert). Connection: GPIO10, GPIO11, GPIO12.
8. Buzzer. Purpose: local alert in Alert mode. Connection: GPIO13.

NETWORK AND CLOUD (Google Cloud Platform)
- The ESP32 connects to a Wi-Fi access point and sends a JSON report over HTTPS at each report interval: trap ID, timestamp, event counts per class (aedes_likely, other_mosquito, non_mosquito, unclassified), temperature, humidity, water level and current mode.
- Cloud Run (Ingest API): validates the report, stores it, and replies with the trap mode (normal, watch, alert), evidence level and report interval.
- Firestore (database): stores readings, events, egg counts and outbreak records.
- Analysis service: computes the breeding-evidence level (0 none, 1 adult activity, 2 probable breeding, 3 sustained breeding), sets the trap mode and raises an early warning at level 2 or higher.
- Optional: Cloud Scheduler with a function that looks up the official dengue outbreak status (iDengue) for the trap's coordinates.
- Web dashboard (Firebase Hosting or Cloud Run): live view, history, map, evidence level and early warning, and a maintenance form where staff enter egg counts after each paddle check.

DATA FLOW TO SHOW WITH ARROWS
Sensors -> ESP32 (edge classification) -> Wi-Fi -> HTTPS -> Cloud Run -> Firestore -> Analysis -> Dashboard.
Return path: Cloud Run reply -> ESP32 -> fan, LEDs and buzzer change to the new trap mode.
Staff -> Dashboard -> egg counts -> Firestore.
