#ifndef RNR_FRONTEND_SETTINGS_WIN32_H
#define RNR_FRONTEND_SETTINGS_WIN32_H

#include <windows.h>
#include <stdint.h>

#include "rnr_gamepad_input_win32.h"

#define RNR_GAME_TITLE L"Rock n' Roll Racing 2"
#define RNR_WIN_BINDING_COUNT 12
#define RNR_INPUT_SOURCE_KEYBOARD 0
#define RNR_INPUT_SOURCE_GAMEPAD 1
#define RNR_INPUT_SOURCE_GAMEPAD_2 2
#define RNR_LOCAL_PLAYERS 2

typedef enum RockNRollRacingWinBindingAction {
    RNR_WIN_BIND_UP = 0, RNR_WIN_BIND_DOWN, RNR_WIN_BIND_LEFT, RNR_WIN_BIND_RIGHT,
    RNR_WIN_BIND_SNES_B, RNR_WIN_BIND_SNES_A, RNR_WIN_BIND_SNES_Y,
    RNR_WIN_BIND_SNES_X, RNR_WIN_BIND_SNES_L, RNR_WIN_BIND_SNES_R,
    RNR_WIN_BIND_START, RNR_WIN_BIND_SELECT
} RockNRollRacingWinBindingAction;

typedef struct RockNRollRacingPlayerInputWin32 {
    int input_source;
    int auto_gas;
    UINT bindings[RNR_WIN_BINDING_COUNT];
    int gamepad_bindings[RNR_WIN_BINDING_COUNT];
} RockNRollRacingPlayerInputWin32;

typedef struct RockNRollRacingFrontendSettingsWin32 {
    int integer_scale;
    int pause_on_focus_loss;
    int auto_run_on_load;
    int fullscreen_on_play;
    int show_fps_counter;
    int ntsc_frame_lock;
    int career_circuit;
    int speed_percent;
    int jet_skips;
    int widescreen;
    int snapshot_slot;
    int welcome_shown;
    RockNRollRacingPlayerInputWin32 players[RNR_LOCAL_PLAYERS];
} RockNRollRacingFrontendSettingsWin32;

void rnr_frontend_settings_win32_defaults(RockNRollRacingFrontendSettingsWin32 *s);
void rnr_frontend_settings_win32_classic(RockNRollRacingFrontendSettingsWin32 *s);
void rnr_frontend_settings_win32_load(RockNRollRacingFrontendSettingsWin32 *s,
                                          const wchar_t *path);
int rnr_frontend_settings_win32_save(const RockNRollRacingFrontendSettingsWin32 *s,
                                         const wchar_t *path);
uint16_t rnr_frontend_settings_win32_input(
    const RockNRollRacingPlayerInputWin32 *player, UINT virtual_key);
int rnr_frontend_toggle_gas(RockNRollRacingPlayerInputWin32 *player,
                            const RockNRollRacingGamepadInputWin32 *pad, int *previous);
const wchar_t *rnr_frontend_settings_win32_action_name(int action);
void rnr_frontend_settings_win32_key_name(UINT virtual_key,
                                               wchar_t *text, size_t capacity);
int rnr_frontend_settings_win32_dialog(HWND parent, HINSTANCE instance,
                                           RockNRollRacingFrontendSettingsWin32 *s);
int rnr_frontend_controls_win32_dialog(HWND parent, HINSTANCE instance,
                                           RockNRollRacingFrontendSettingsWin32 *s,
                                           RockNRollRacingGamepadsWin32 *gamepads);

#endif
