const int SENSOR_PIN = A0;
const int STATUS_LED = D4; // Built-in ESP-12E blue LED (active-LOW)

const int DRY_VALUE = 790;
const int WET_VALUE = 390;

void setup() {
  pinMode(STATUS_LED, OUTPUT);
  digitalWrite(STATUS_LED, HIGH);
  Serial.begin(115200);
  delay(1000);
  Serial.println("Booted - reading soil moisture...");
}

void loop() {
  int raw = analogRead(SENSOR_PIN);
  int moisture = constrain(map(raw, DRY_VALUE, WET_VALUE, 0, 100), 0, 100);

  Serial.print("Raw: ");
  Serial.print(raw);
  Serial.print(" | Moisture: ");
  Serial.print(moisture);
  Serial.println("%");

  if (moisture < 30) {
    digitalWrite(STATUS_LED, LOW);
    delay(150);
    digitalWrite(STATUS_LED, HIGH);
    delay(850);
  } else if (moisture < 60) {
    digitalWrite(STATUS_LED, LOW);
    delay(1000);
  } else {
    digitalWrite(STATUS_LED, HIGH);
    delay(1000);
  }
}