# Import necessary modules
import network       # For Wi-Fi connectivity
import time          # For delays and timing
import urequests     # For making HTTP requests
import dht           # For interfacing with DHT sensors
from machine import Pin  # For controlling GPIO pins

# Wi-Fi credentials
ssid = 'Wokwi-GUEST'     # SSID of the Wi-Fi network
password = ''            # Password (empty for open networks like Wokwi-GUEST)

# ThingSpeak API configuration

THINGSPEAK_API_KEY = 'IYTLQJ5EKESG6V8O'  # Your ThingSpeak Write API Key

THINGSPEAK_URL = 'https://api.thingspeak.com/update'  # ThingSpeak endpoint

HOOK_PINS = {
    1: Pin(2, Pin.IN, Pin.PULL_UP), #field1, Andrei
    2: Pin(3, Pin.IN, Pin.PULL_UP), #field2, Sveta
    3: Pin(4, Pin.IN, Pin.PULL_UP), #field3, Nadja   
    4: Pin(5, Pin.IN, Pin.PULL_UP), #field4, Artem
}

DEBOUNCE_MS = 150
MIN_UPDATE_INTERVAL_S = 60 # ThingSpeak free tier allows updates ~every 15s
last_sent_states = None
last_send_time = time.ticks_add(time.ticks_ms(), -MIN_UPDATE_INTERVAL_S * 1000)
# Set up Wi-Fi in station mode

wlan = network.WLAN(network.STA_IF)  # Create a WLAN object in station mode, the device connects to a Wi-Fi network as a client. Other option: AP_IF, Access Point mode – the device creates its own Wi-Fi network (hotspot).

wlan.active(True)                    # Activate the Wi-Fi interface

wlan.connect(ssid, password)         # Connect to the specified Wi-Fi network



# Wait until connected

print("Connecting to Wi-Fi...", end="")

while not wlan.isconnected():

    print(".", end="")               # Print dots while waiting

    time.sleep(0.5)                  # Wait half a second before retrying



# Once connected, print confirmation and IP address

print("\nConnected!")

print("IP address:", wlan.ifconfig()[0])  # Display the assigned IP address

# Returns key hook states with debounce

def read_debounced_states():
    states = {}
    for hook_id, pin in HOOK_PINS.items():
        first = pin.value()
        time.sleep_ms(DEBOUNCE_MS)
        second = pin.value()
        raw_low = first if first == second else pin.value()
        # Active-low: 0V (pin == 0) means switch closed = key on hook (1)
        states[hook_id] = 1 if raw_low == 0 else 0
        print(f"State={hook_id}: {states[hook_id]}")
    return states

# Function to send hook states to thingspeak

def send_to_thingspeak(states):

    if states is None:

        print("No data to send.")

        return

    try:

        # Send HTTP POST request to ThingSpeak with hook states data
        print("Trying to send data")
        params = [f"api_key={THINGSPEAK_API_KEY}"]
        for hook_id, val in states.items():
            params.append(f"field{hook_id}={val}")
        payload = "&".join(params) 
        response = urequests.post(

            THINGSPEAK_URL,

            data=payload,

            headers={'Content-Type': 'application/x-www-form-urlencoded'}

        )

        response_text = response.text.strip()
        print("ThingSpeak response:", response_text)  # Print server response

        response.close()  # Close the connection
        return int(response_text) > 0

    except Exception as e:

        print("Failed to send data:", e)  # Handle any errors
        return False



# Main loop: read sensor and send data every 15 seconds

while True:

    current_states = read_debounced_states()
    now = time.ticks_ms()
    elapsed_s = time.ticks_diff(now, last_send_time) / 1000
    print("elapsed time {}, now {}, last_send_time {}".format(elapsed_s, now, last_send_time))
    state_changed = current_states != last_sent_states
    if state_changed and elapsed_s >= MIN_UPDATE_INTERVAL_S:
        print("Sending data to ThingSpeak...")
        if send_to_thingspeak(current_states):
            last_sent_states = dict(current_states)
            last_send_time = now
            print("Updated ThingSpeak:", current_states)
        else:
            print("Update rejected or failed; retrying next cycle")

    time.sleep(1)  # Short delay to avoid rapid re-triggering
    