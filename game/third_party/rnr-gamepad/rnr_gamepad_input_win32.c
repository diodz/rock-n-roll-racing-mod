#include "rnr_gamepad_input_win32.h"

#include "rnr_app_core.h"

#include <SDL3/SDL.h>
#include <string.h>
#include <wchar.h>

#define GAMEPAD_REFRESH_FRAMES 60u
#define GAMEPAD_STICK_PRESS 16384
#define GAMEPAD_TRIGGER_PRESS 16384

static void utf8_to_wide(const char *text, wchar_t *wide, size_t capacity) {
    int result;
    if (!wide || capacity == 0u) return;
    wide[0] = L'\0';
    if (!text || !text[0]) return;
    result = MultiByteToWideChar(CP_UTF8, 0, text, -1, wide, (int)capacity);
    if (result <= 0) wide[0] = L'\0';
    wide[capacity - 1u] = L'\0';
}

static void close_gamepad(RockNRollRacingGamepadInputWin32 *input) {
    if (!input) return;
    if (input->handle) SDL_CloseGamepad(input->handle);
    input->handle = NULL;
    input->name[0] = L'\0';
}

int rnr_gamepad_win32_refresh(RockNRollRacingGamepadsWin32 *pads, int rescan) {
    SDL_JoystickID *gamepads;
    int count = 0;
    int index, slot, changed = 0, empty = 0;
    if (!pads || !pads->initialized) return 0;
    SDL_UpdateGamepads();
    for (slot = 0; slot < RNR_GAMEPAD_SLOTS; ++slot) {
        RockNRollRacingGamepadInputWin32 *input = &pads->slots[slot];
        if (input->handle && !SDL_GamepadConnected(input->handle)) {
            close_gamepad(input);
            changed = 1;
        }
        if (!input->handle) empty = 1;
    }
    if (!empty) return changed;
    if (pads->refresh_countdown > 0u) --pads->refresh_countdown;
    if (!rescan && !changed && pads->refresh_countdown) return 0;
    pads->refresh_countdown = GAMEPAD_REFRESH_FRAMES;
    gamepads = SDL_GetGamepads(&count);
    if (!gamepads) return changed;
    for (index = 0; index < count; ++index) {
        RockNRollRacingGamepadInputWin32 *input = NULL;
        for (slot = 0; slot < RNR_GAMEPAD_SLOTS; ++slot) {
            SDL_Gamepad *handle = pads->slots[slot].handle;
            if (handle && SDL_GetGamepadID(handle) == gamepads[index]) break;
            if (!handle && !input) input = &pads->slots[slot];
        }
        if (slot != RNR_GAMEPAD_SLOTS || !input) continue;
        input->handle = SDL_OpenGamepad(gamepads[index]);
        if (input->handle) {
            utf8_to_wide(SDL_GetGamepadName(input->handle), input->name,
                         sizeof(input->name) / sizeof(input->name[0]));
            if (!input->name[0])
                wcscpy_s(input->name,
                         sizeof(input->name) / sizeof(input->name[0]),
                         L"Connected gamepad");
            changed = 1;
        }
    }
    SDL_free(gamepads);
    return changed;
}

int rnr_gamepad_win32_initialize(RockNRollRacingGamepadsWin32 *pads,
                                     const wchar_t *mapping_path) {
    char utf8_path[MAX_PATH * 4];
    int length;
    if (!pads) return 0;
    memset(pads, 0, sizeof(*pads));
    SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "0");
    if (!SDL_InitSubSystem(SDL_INIT_GAMEPAD)) return 0;
    pads->initialized = 1;
    SDL_SetGamepadEventsEnabled(false);
    if (mapping_path && mapping_path[0]) {
        length = WideCharToMultiByte(CP_UTF8, 0, mapping_path, -1,
                                     utf8_path, (int)sizeof(utf8_path),
                                     NULL, NULL);
        if (length > 0) (void)SDL_AddGamepadMappingsFromFile(utf8_path);
    }
    (void)rnr_gamepad_win32_refresh(pads, 1);
    return 1;
}

void rnr_gamepad_win32_shutdown(RockNRollRacingGamepadsWin32 *pads) {
    int slot;
    if (!pads) return;
    for (slot = 0; slot < RNR_GAMEPAD_SLOTS; ++slot)
        close_gamepad(&pads->slots[slot]);
    if (pads->initialized) SDL_QuitSubSystem(SDL_INIT_GAMEPAD);
    memset(pads, 0, sizeof(*pads));
}

static int control_pressed(SDL_Gamepad *gamepad, int control) {
    Sint16 axis;
    if (!gamepad) return 0;
    switch (control) {
        case RNR_GAMEPAD_DPAD_UP: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_UP);
        case RNR_GAMEPAD_DPAD_DOWN: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_DOWN);
        case RNR_GAMEPAD_DPAD_LEFT: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_LEFT);
        case RNR_GAMEPAD_DPAD_RIGHT: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_RIGHT);
        case RNR_GAMEPAD_LEFT_STICK_UP:
            axis = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTY);
            return axis < -GAMEPAD_STICK_PRESS;
        case RNR_GAMEPAD_LEFT_STICK_DOWN:
            axis = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTY);
            return axis > GAMEPAD_STICK_PRESS;
        case RNR_GAMEPAD_LEFT_STICK_LEFT:
            axis = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTX);
            return axis < -GAMEPAD_STICK_PRESS;
        case RNR_GAMEPAD_LEFT_STICK_RIGHT:
            axis = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTX);
            return axis > GAMEPAD_STICK_PRESS;
        case RNR_GAMEPAD_FACE_SOUTH: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_SOUTH);
        case RNR_GAMEPAD_FACE_EAST: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_EAST);
        case RNR_GAMEPAD_FACE_WEST: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_WEST);
        case RNR_GAMEPAD_FACE_NORTH: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_NORTH);
        case RNR_GAMEPAD_LEFT_SHOULDER: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_LEFT_SHOULDER);
        case RNR_GAMEPAD_RIGHT_SHOULDER: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER);
        case RNR_GAMEPAD_LEFT_TRIGGER:
            return SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFT_TRIGGER) > GAMEPAD_TRIGGER_PRESS;
        case RNR_GAMEPAD_RIGHT_TRIGGER:
            return SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_RIGHT_TRIGGER) > GAMEPAD_TRIGGER_PRESS;
        case RNR_GAMEPAD_START: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_START);
        case RNR_GAMEPAD_BACK: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_BACK);
        case RNR_GAMEPAD_LEFT_STICK_BUTTON: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_LEFT_STICK);
        case RNR_GAMEPAD_RIGHT_STICK_BUTTON: return SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_RIGHT_STICK);
        default: return 0;
    }
}

uint16_t rnr_gamepad_win32_poll(
    const RockNRollRacingGamepadInputWin32 *input,
    const int bindings[RNR_GAMEPAD_BINDING_COUNT]) {
    static const uint16_t masks[RNR_GAMEPAD_BINDING_COUNT] = {
        RNR_INPUT_UP, RNR_INPUT_DOWN, RNR_INPUT_LEFT,
        RNR_INPUT_RIGHT, RNR_INPUT_B, RNR_INPUT_A,
        RNR_INPUT_Y, RNR_INPUT_X, RNR_INPUT_L,
        RNR_INPUT_R, RNR_INPUT_START, RNR_INPUT_SELECT
    };
    uint16_t result = 0u;
    int index;
    if (!rnr_gamepad_win32_connected(input) || !bindings) return 0u;
    for (index = 0; index < RNR_GAMEPAD_BINDING_COUNT; ++index)
        if (control_pressed(input->handle, bindings[index])) result |= masks[index];
    return result;
}

int rnr_gamepad_win32_connected(const RockNRollRacingGamepadInputWin32 *input) {
    return input && input->handle && SDL_GamepadConnected(input->handle);
}

const wchar_t *rnr_gamepad_win32_name(const RockNRollRacingGamepadInputWin32 *input) {
    if (!rnr_gamepad_win32_connected(input)) return L"No gamepad connected";
    return input->name[0] ? input->name : L"Connected gamepad";
}

void rnr_gamepad_win32_default_bindings(
    int bindings[RNR_GAMEPAD_BINDING_COUNT]) {
    if (!bindings) return;
    bindings[0] = RNR_GAMEPAD_DPAD_UP;
    bindings[1] = RNR_GAMEPAD_DPAD_DOWN;
    bindings[2] = RNR_GAMEPAD_DPAD_LEFT;
    bindings[3] = RNR_GAMEPAD_DPAD_RIGHT;
    bindings[4] = RNR_GAMEPAD_FACE_SOUTH;
    bindings[5] = RNR_GAMEPAD_FACE_EAST;
    bindings[6] = RNR_GAMEPAD_FACE_WEST;
    bindings[7] = RNR_GAMEPAD_FACE_NORTH;
    bindings[8] = RNR_GAMEPAD_LEFT_SHOULDER;
    bindings[9] = RNR_GAMEPAD_RIGHT_SHOULDER;
    bindings[10] = RNR_GAMEPAD_START;
    bindings[11] = RNR_GAMEPAD_BACK;
}

const wchar_t *rnr_gamepad_win32_control_name(int control) {
    static const wchar_t *names[] = {
        L"", L"D-pad Up", L"D-pad Down", L"D-pad Left", L"D-pad Right",
        L"Left Stick Up", L"Left Stick Down", L"Left Stick Left",
        L"Left Stick Right", L"South / bottom face button",
        L"East / right face button", L"West / left face button",
        L"North / top face button", L"Left shoulder", L"Right shoulder",
        L"Left trigger", L"Right trigger", L"Start / Menu", L"Back / View",
        L"Left stick button", L"Right stick button"
    };
    if (control < RNR_GAMEPAD_DPAD_UP || control > RNR_GAMEPAD_CONTROL_LAST)
        return L"Unknown gamepad control";
    return names[control];
}

int rnr_gamepad_win32_capture_control(RockNRollRacingGamepadInputWin32 *input) {
    int control;
    if (!rnr_gamepad_win32_connected(input)) return 0;
    if (!input->handle) return 0;
    for (control = RNR_GAMEPAD_DPAD_UP;
         control <= RNR_GAMEPAD_CONTROL_LAST; ++control)
        if (control_pressed(input->handle, control)) return control;
    return 0;
}

static const wchar_t *button_label_name(SDL_GamepadButtonLabel label) {
    switch (label) {
        case SDL_GAMEPAD_BUTTON_LABEL_A: return L"A";
        case SDL_GAMEPAD_BUTTON_LABEL_B: return L"B";
        case SDL_GAMEPAD_BUTTON_LABEL_X: return L"X";
        case SDL_GAMEPAD_BUTTON_LABEL_Y: return L"Y";
        case SDL_GAMEPAD_BUTTON_LABEL_CROSS: return L"Cross";
        case SDL_GAMEPAD_BUTTON_LABEL_CIRCLE: return L"Circle";
        case SDL_GAMEPAD_BUTTON_LABEL_SQUARE: return L"Square";
        case SDL_GAMEPAD_BUTTON_LABEL_TRIANGLE: return L"Triangle";
        default: return L"";
    }
}

void rnr_gamepad_win32_control_display_name(
    const RockNRollRacingGamepadInputWin32 *input, int control,
    wchar_t *text, size_t capacity) {
    SDL_GamepadButton button = SDL_GAMEPAD_BUTTON_INVALID;
    const wchar_t *label = L"";
    const wchar_t *base;
    if (!text || capacity == 0u) return;
    base = rnr_gamepad_win32_control_name(control);
    if (input && rnr_gamepad_win32_connected(input)) {
        switch (control) {
            case RNR_GAMEPAD_FACE_SOUTH: button = SDL_GAMEPAD_BUTTON_SOUTH; break;
            case RNR_GAMEPAD_FACE_EAST: button = SDL_GAMEPAD_BUTTON_EAST; break;
            case RNR_GAMEPAD_FACE_WEST: button = SDL_GAMEPAD_BUTTON_WEST; break;
            case RNR_GAMEPAD_FACE_NORTH: button = SDL_GAMEPAD_BUTTON_NORTH; break;
            default: break;
        }
        if (button != SDL_GAMEPAD_BUTTON_INVALID)
            label = button_label_name(SDL_GetGamepadButtonLabel(input->handle, button));
    }
    if (label[0])
        (void)_snwprintf(text, capacity, L"%s (%s)", base, label);
    else
        (void)_snwprintf(text, capacity, L"%s", base);
    text[capacity - 1u] = L'\0';
}
