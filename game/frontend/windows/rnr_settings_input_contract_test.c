#if !defined(_WIN32)
#error This test requires Windows.
#endif

#include <windows.h>

#include <stdio.h>
#include <string.h>
#include <SDL3/SDL.h>

#include "rnr_frontend_settings_win32.h"
#include "rnr_static_recomp.h"

#define CHECK(expression) do { \
    if (!(expression)) { \
        fprintf(stderr, "FAIL line %d: %s\n", __LINE__, #expression); \
        return 1; \
    } \
} while (0)

/* Exercise the actual SDL adapter without depending on connected hardware. */
static int two_virtual_gamepads(void)
{
    RockNRollRacingGamepadsWin32 pads;
    SDL_JoystickID first, second, replacement;
    SDL_VirtualJoystickDesc desc;
    SDL_Joystick *a, *b;
    RockNRollRacingFrontendSettingsWin32 settings;
    int previous = 0;
    rnr_frontend_settings_win32_defaults(&settings);
    int bindings[RNR_GAMEPAD_BINDING_COUNT];
    SDL_SetHint(SDL_HINT_JOYSTICK_DIRECTINPUT, "0");
    SDL_SetHint(SDL_HINT_XINPUT_ENABLED, "0");
    SDL_SetHint(SDL_HINT_JOYSTICK_GAMEINPUT, "0");
    SDL_SetHint(SDL_HINT_JOYSTICK_HIDAPI, "0");
    SDL_SetHint(SDL_HINT_JOYSTICK_RAWINPUT, "0");
    SDL_SetHint(SDL_HINT_JOYSTICK_WGI, "0");
    CHECK(rnr_gamepad_win32_initialize(&pads, NULL));
    rnr_gamepad_win32_default_bindings(bindings);
    SDL_INIT_INTERFACE(&desc);
    desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.naxes = SDL_GAMEPAD_AXIS_COUNT;
    desc.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    desc.name = "Local multiplayer test pad";
    first = SDL_AttachVirtualJoystick(&desc);
    second = SDL_AttachVirtualJoystick(&desc);
    CHECK(first && second);
    CHECK(rnr_gamepad_win32_refresh(&pads, 1));
    CHECK(SDL_GetGamepadID(pads.slots[0].handle) == first);
    CHECK(SDL_GetGamepadID(pads.slots[1].handle) == second);
    a = SDL_GetGamepadJoystick(pads.slots[0].handle);
    b = SDL_GetGamepadJoystick(pads.slots[1].handle);
    CHECK(SDL_SetJoystickVirtualButton(a, SDL_GAMEPAD_BUTTON_SOUTH, true));
    CHECK(SDL_SetJoystickVirtualButton(b, SDL_GAMEPAD_BUTTON_DPAD_RIGHT, true));
    (void)rnr_gamepad_win32_refresh(&pads, 0);
    CHECK(rnr_gamepad_win32_poll(&pads.slots[0], bindings) == RNR_INPUT_B);
    CHECK(rnr_gamepad_win32_poll(&pads.slots[1], bindings) == RNR_INPUT_RIGHT);
    CHECK(SDL_SetJoystickVirtualButton(a, SDL_GAMEPAD_BUTTON_LEFT_STICK, true));
    (void)rnr_gamepad_win32_refresh(&pads, 0);
    CHECK(rnr_frontend_toggle_gas(&settings.players[0], &pads.slots[0], &previous));
    CHECK(!rnr_frontend_toggle_gas(&settings.players[0], &pads.slots[0], &previous));
    CHECK(!settings.players[0].auto_gas && settings.players[1].auto_gas);
    CHECK(SDL_SetJoystickVirtualButton(a, SDL_GAMEPAD_BUTTON_LEFT_STICK, false));
    (void)rnr_gamepad_win32_refresh(&pads, 0);
    CHECK(!rnr_frontend_toggle_gas(&settings.players[0], &pads.slots[0], &previous));
    settings.players[0].gamepad_bindings[RNR_WIN_BIND_SNES_B] = RNR_GAMEPAD_LEFT_STICK_BUTTON;
    CHECK(SDL_SetJoystickVirtualButton(a, SDL_GAMEPAD_BUTTON_LEFT_STICK, true));
    (void)rnr_gamepad_win32_refresh(&pads, 0);
    CHECK(!rnr_frontend_toggle_gas(&settings.players[0], &pads.slots[0], &previous));
    CHECK(!settings.players[0].auto_gas);
    CHECK(SDL_DetachVirtualJoystick(first));
    CHECK(rnr_gamepad_win32_refresh(&pads, 1));
    CHECK(!rnr_gamepad_win32_connected(&pads.slots[0]));
    CHECK(rnr_gamepad_win32_poll(&pads.slots[0], bindings) == 0);
    CHECK(SDL_GetGamepadID(pads.slots[1].handle) == second);
    CHECK(rnr_gamepad_win32_poll(&pads.slots[1], bindings) == RNR_INPUT_RIGHT);
    replacement = SDL_AttachVirtualJoystick(&desc);
    CHECK(replacement);
    CHECK(rnr_gamepad_win32_refresh(&pads, 1));
    CHECK(SDL_GetGamepadID(pads.slots[0].handle) == replacement);
    CHECK(SDL_GetGamepadID(pads.slots[1].handle) == second);
    CHECK(SDL_DetachVirtualJoystick(replacement));
    CHECK(SDL_DetachVirtualJoystick(second));
    rnr_gamepad_win32_shutdown(&pads);
    puts("PASS two independent SDL pads, disconnect, and slot preservation");
    return 0;
}

int main(void)
{
    static const UINT accessible_keys[RNR_WIN_BINDING_COUNT] = {
        VK_UP, VK_DOWN, VK_LEFT, VK_RIGHT,
        'D', 'F', 'A', 'S', 'E', 'R', 'G', 'T'
    };
    static const UINT player2_keys[RNR_WIN_BINDING_COUNT] = {
        'I', 'K', 'J', 'L', 'Z', 'X', 'C', 'V', 'U', 'O', VK_RETURN, VK_SPACE
    };
    static const uint16_t masks[RNR_WIN_BINDING_COUNT] = {
        RNR_INPUT_UP, RNR_INPUT_DOWN, RNR_INPUT_LEFT,
        RNR_INPUT_RIGHT, RNR_INPUT_B, RNR_INPUT_A,
        RNR_INPUT_Y, RNR_INPUT_X, RNR_INPUT_L,
        RNR_INPUT_R, RNR_INPUT_START, RNR_INPUT_SELECT
    };
    static const int gamepad[RNR_WIN_BINDING_COUNT] = {
        RNR_GAMEPAD_DPAD_UP, RNR_GAMEPAD_DPAD_DOWN,
        RNR_GAMEPAD_DPAD_LEFT, RNR_GAMEPAD_DPAD_RIGHT,
        RNR_GAMEPAD_FACE_SOUTH, RNR_GAMEPAD_FACE_EAST,
        RNR_GAMEPAD_FACE_WEST, RNR_GAMEPAD_FACE_NORTH,
        RNR_GAMEPAD_LEFT_SHOULDER, RNR_GAMEPAD_RIGHT_SHOULDER,
        RNR_GAMEPAD_START, RNR_GAMEPAD_BACK
    };
    RockNRollRacingFrontendSettingsWin32 settings;
    RockNRollRacingFrontendSettingsWin32 loaded;
    wchar_t path[MAX_PATH];
    int index;

    CHECK(GetFullPathNameW(L"rnr-input-settings-contract.ini", MAX_PATH,
                           path, NULL) > 0u);
    (void)DeleteFileW(path);

    rnr_frontend_settings_win32_defaults(&settings);
    CHECK(settings.speed_percent == 100);
    CHECK(settings.jet_skips == 0);
    CHECK(settings.career_circuit == 0);
    CHECK(settings.players[0].auto_gas && settings.players[1].auto_gas);
    for (index = 0; index < RNR_WIN_BINDING_COUNT; ++index) {
        CHECK(settings.players[1].bindings[index] == player2_keys[index]);
        CHECK(settings.players[1].gamepad_bindings[index] == gamepad[index]);
        CHECK(rnr_frontend_settings_win32_input(
                  &settings.players[1], player2_keys[index]) == masks[index]);
        CHECK(!rnr_frontend_settings_win32_input(
                  &settings.players[0], player2_keys[index]));
        CHECK(!rnr_frontend_settings_win32_input(
                  &settings.players[1], accessible_keys[index]));
        CHECK(settings.players[0].bindings[index] == accessible_keys[index]);
        CHECK(settings.players[0].gamepad_bindings[index] == gamepad[index]);
        CHECK(rnr_frontend_settings_win32_input(
                  &settings.players[0], settings.players[0].bindings[index]) == masks[index]);
    }
    CHECK(settings.players[0].bindings[10] == 'G');
    CHECK(settings.players[0].bindings[11] == 'T');

    settings.players[0].input_source = RNR_INPUT_SOURCE_GAMEPAD;
    settings.players[1].input_source = RNR_INPUT_SOURCE_GAMEPAD_2;
    settings.players[1].auto_gas = 0;
    settings.players[1].bindings[RNR_WIN_BIND_SNES_B] = 'N';
    settings.players[1].gamepad_bindings[RNR_WIN_BIND_UP] = RNR_GAMEPAD_LEFT_STICK_UP;
    settings.welcome_shown = 1;
    settings.snapshot_slot = 4;
    settings.career_circuit = 3;
    settings.speed_percent = 110;
    settings.jet_skips = 6;
    CHECK(rnr_frontend_settings_win32_save(&settings, path));
    memset(&loaded, 0, sizeof(loaded));
    rnr_frontend_settings_win32_load(&loaded, path);
    CHECK(loaded.players[0].input_source == RNR_INPUT_SOURCE_GAMEPAD);
    CHECK(loaded.players[1].input_source == RNR_INPUT_SOURCE_GAMEPAD_2);
    CHECK(loaded.players[0].auto_gas && !loaded.players[1].auto_gas);
    CHECK(loaded.players[1].gamepad_bindings[RNR_WIN_BIND_UP] == RNR_GAMEPAD_LEFT_STICK_UP);
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[1], 'N') == RNR_INPUT_B);
    CHECK(!rnr_frontend_settings_win32_input(&loaded.players[1], 'Z'));
    CHECK(loaded.welcome_shown == 1);
    CHECK(loaded.snapshot_slot == 4);
    CHECK(loaded.speed_percent == 110);
    CHECK(loaded.jet_skips == 6);
    CHECK(loaded.career_circuit == 3);
    for (index = 0; index < RNR_WIN_BINDING_COUNT; ++index) {
        CHECK(loaded.players[0].bindings[index] == accessible_keys[index]);
        CHECK(loaded.players[0].gamepad_bindings[index] == gamepad[index]);
        CHECK(rnr_frontend_settings_win32_input(
                  &loaded.players[0], loaded.players[0].bindings[index]) == masks[index]);
    }

    settings.players[0].auto_gas = 0;
    settings.players[1].auto_gas = 1;
    CHECK(rnr_frontend_settings_win32_save(&settings, path));
    CHECK(WritePrivateProfileStringW(L"Input", L"Action10", L"84", path));
    CHECK(WritePrivateProfileStringW(L"Input", L"Action11", L"71", path));
    rnr_frontend_settings_win32_load(&loaded, path);
    CHECK(!loaded.players[0].auto_gas && loaded.players[1].auto_gas);
    CHECK(loaded.players[0].bindings[10] == 'T');
    CHECK(loaded.players[0].bindings[11] == 'G');
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[0], 'T') ==
          RNR_INPUT_START);
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[0], 'G') ==
          RNR_INPUT_SELECT);

    CHECK(WritePrivateProfileStringW(L"Input", L"Action11", L"84", path));
    rnr_frontend_settings_win32_load(&loaded, path);
    CHECK(loaded.players[0].bindings[10] == 'G');
    CHECK(loaded.players[0].bindings[11] == 'T');
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[0], 'G') ==
          RNR_INPUT_START);
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[0], 'T') ==
          RNR_INPUT_SELECT);

    CHECK(WritePrivateProfileStringW(L"Input2", L"Source", L"1", path));
    CHECK(WritePrivateProfileStringW(L"Input2", L"Action4", L"68", path));
    CHECK(WritePrivateProfileStringW(L"Career", L"HumanSpeedPercent", L"600", path));
    CHECK(WritePrivateProfileStringW(L"Career", L"JetSkips", L"7", path));
    CHECK(WritePrivateProfileStringW(L"Career", L"Circuit", L"10", path));
    rnr_frontend_settings_win32_load(&loaded, path);
    CHECK(loaded.speed_percent == 100);
    CHECK(loaded.jet_skips == 0);
    CHECK(loaded.career_circuit == 0);
    CHECK(loaded.players[0].input_source == RNR_INPUT_SOURCE_GAMEPAD);
    CHECK(loaded.players[1].input_source == RNR_INPUT_SOURCE_KEYBOARD);
    CHECK(!rnr_frontend_settings_win32_input(&loaded.players[1], 'D'));
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[0], 'D') == RNR_INPUT_B);

    /* A legacy Classic profile includes Z, X, Return and Space for P1. */
    rnr_frontend_settings_win32_classic(&settings);
    CHECK(rnr_frontend_settings_win32_save(&settings, path));
    CHECK(WritePrivateProfileStringW(L"Input", L"AutoGas", NULL, path));
    CHECK(WritePrivateProfileStringW(L"Input2", NULL, NULL, path));
    rnr_frontend_settings_win32_load(&loaded, path);
    CHECK(loaded.players[0].auto_gas && loaded.players[1].auto_gas);
    CHECK(rnr_frontend_settings_win32_input(&loaded.players[0], 'Z') == RNR_INPUT_B);
    for (index = 0; index < RNR_WIN_BINDING_COUNT; ++index) {
        UINT key = loaded.players[1].bindings[index];
        CHECK(rnr_frontend_settings_win32_input(&loaded.players[1], key) == masks[index]);
        CHECK(!rnr_frontend_settings_win32_input(&loaded.players[0], key));
    }
    CHECK(DeleteFileW(path));
    puts("PASS independent keyboard/gamepad bindings, settings round-trip, and legacy recovery");
    return two_virtual_gamepads();
}
