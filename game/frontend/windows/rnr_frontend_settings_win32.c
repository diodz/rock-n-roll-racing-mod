#include "rnr_frontend_settings_win32.h"
#include "rnr_app_core.h"
#include <stdio.h>
#include <string.h>

#define SETTINGS_CLASS L"RockNRollRacingFrontendSettings"
#define CONTROLS_CLASS L"RockNRollRacingControls"
#define SETTINGS_TITLE RNR_GAME_TITLE L" Settings"
#define CONTROLS_TITLE RNR_GAME_TITLE L" Controller Bindings"
#define ID_SCALE 3101
#define ID_PAUSE_FOCUS 3102
#define ID_AUTO_RUN 3103
#define ID_SHOW_STATUS 3104
#define ID_SLOT 3105
#define ID_ACCESSIBLE 3106
#define ID_CLASSIC 3107
#define ID_APPLY 3108
#define ID_CANCEL 3109
#define ID_FULLSCREEN_SETTING 3110
#define ID_FPS_COUNTER 3111
#define ID_NTSC_FRAME_LOCK 3112
#define ID_CAREER_CIRCUIT 3113
#define ID_HUMAN_SPEED 3114
#define ID_JET_SKIPS 3115
#define ID_CONTROL_BASE 3200
#define ID_INPUT_SOURCE 3300
#define ID_CONTROLS_ACCESSIBLE 3301
#define ID_CONTROLS_CLASSIC 3302
#define ID_CONTROLS_GAMEPAD_DEFAULTS 3303
#define ID_CONTROLS_APPLY 3304
#define ID_CONTROLS_CANCEL 3305
#define ID_CONTROLLER_STATUS 3306
#define ID_PLAYER 3307
#define ID_AUTO_GAS 3308
#define ID_GAMEPAD_CHANGE_BASE 3400
#define ID_GAMEPAD_CAPTURE_TIMER 1
#define ID_GAMEPAD_REFRESH_TIMER 2
#define WM_CANCEL_GAMEPAD_CAPTURE (WM_APP + 41)
#define WM_CANCEL_KEYBOARD_CAPTURE (WM_APP + 42)
#define WM_COMPLETE_KEYBOARD_CAPTURE (WM_APP + 43)

typedef struct DialogContext {
    RockNRollRacingFrontendSettingsWin32 value;
    RockNRollRacingFrontendSettingsWin32 *target;
    int accepted;
    HWND parent;
    HWND controls[RNR_WIN_BINDING_COUNT];
    HWND gamepad_assignments[RNR_WIN_BINDING_COUNT];
    HWND gamepad_changes[RNR_WIN_BINDING_COUNT];
    HWND player_selector;
    int player;
    HWND source;
    HWND auto_gas;
    HWND controller_status;
    HWND assigned_header;
    HWND change_header;
    HWND keyboard_help_group;
    HWND keyboard_help_text;
    HWND gamepad_help_group;
    HWND gamepad_help_text;
    HWND accessible_defaults;
    HWND classic_defaults;
    HWND gamepad_defaults;
    RockNRollRacingGamepadsWin32 *gamepads;
    int capture_action;
    int capture_wait_for_neutral;
    int keyboard_capture_action;
} DialogContext;

static const int speed_options[] = { 75, 100, 110 };
static const int shortcut_options[] = { 0, 6, 5, 4, 3, 2 };
enum { SHORTCUT_COUNT = sizeof(shortcut_options) / sizeof(shortcut_options[0]) };

static int speed_index(int percent) {
    int i;
    for (i=0; i<(int)(sizeof(speed_options)/sizeof(speed_options[0])); ++i)
        if (speed_options[i]==percent) return i;
    return 1; /* Restore the original limit for an invalid configuration. */
}

static void set_font(HWND h) {
    SendMessageW(h, WM_SETFONT, (WPARAM)GetStockObject(DEFAULT_GUI_FONT), TRUE);
}

static void center_dialog(HWND w,HWND parent){
    RECT wr,pr;MONITORINFO mi;HMONITOR monitor;int width,height,x,y;
    if(!w||!GetWindowRect(w,&wr))return;
    if(!parent||!IsWindow(parent)||!GetWindowRect(parent,&pr)){
        pr.left=0;pr.top=0;pr.right=GetSystemMetrics(SM_CXSCREEN);pr.bottom=GetSystemMetrics(SM_CYSCREEN);
    }
    width=wr.right-wr.left;height=wr.bottom-wr.top;
    x=pr.left+((pr.right-pr.left)-width)/2;y=pr.top+((pr.bottom-pr.top)-height)/2;
    monitor=MonitorFromWindow(parent?parent:w,MONITOR_DEFAULTTONEAREST);
    memset(&mi,0,sizeof(mi));mi.cbSize=sizeof(mi);
    if(GetMonitorInfoW(monitor,&mi)){
        if(x<mi.rcWork.left)x=mi.rcWork.left;
        if(y<mi.rcWork.top)y=mi.rcWork.top;
        if(x+width>mi.rcWork.right)x=mi.rcWork.right-width;
        if(y+height>mi.rcWork.bottom)y=mi.rcWork.bottom-height;
    }
    SetWindowPos(w,NULL,x,y,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE);
}

static int keyboard_key_is_reserved(UINT key){
    return key==VK_ESCAPE||key=='1'||key=='2'||(key>=VK_F1&&key<=VK_F8);
}

static int keyboard_bindings_are_valid(
    const UINT bindings[RNR_WIN_BINDING_COUNT]){
    int first;int second;
    if(!bindings)return 0;
    for(first=0;first<RNR_WIN_BINDING_COUNT;first++){
        if(bindings[first]==0u||bindings[first]>0xfeu||
           keyboard_key_is_reserved(bindings[first]))return 0;
        for(second=first+1;second<RNR_WIN_BINDING_COUNT;second++)
            if(bindings[first]==bindings[second])return 0;
    }
    return 1;
}

static void copy_keyboard_defaults(UINT *destination,int player,int classic) {
    static const UINT keyboard[RNR_LOCAL_PLAYERS][RNR_WIN_BINDING_COUNT] = {
        { VK_UP, VK_DOWN, VK_LEFT, VK_RIGHT, 'D','F','A','S','E','R','G','T' },
        { 'I','K','J','L','Z','X','C','V','U','O',VK_RETURN,VK_SPACE }
    };
    memcpy(destination,keyboard[player],sizeof(keyboard[player]));
    if(classic && player==0) {
        destination[4]='Z'; destination[5]='X';
        destination[10]=VK_RETURN; destination[11]=VK_SPACE;
    }
}

static int key_bound(const UINT *bindings,UINT key) {
    int i;
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++)
        if(bindings[i]==key)return 1;
    return 0;
}

/* Migrate old P1-only profiles without stealing a custom or Classic key.
   Keep the remaining P2 keys and fill only the conflicts. */
static void resolve_player2_defaults(RockNRollRacingFrontendSettingsWin32 *s) {
    static const char alternatives[]="DFGTQWYHBNMPRSAEZXCVUIOJKL34567890";
    const UINT *first=s->players[0].bindings;
    UINT *second=s->players[1].bindings;
    int i;
    size_t next=0u;
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++) {
        if(!key_bound(first,second[i]))continue;
        while(alternatives[next]) {
            UINT key=(UINT)alternatives[next++];
            if(!key_bound(first,key)&&!key_bound(second,key)) {
                second[i]=key;break;
            }
        }
    }
}

void rnr_frontend_settings_win32_defaults(RockNRollRacingFrontendSettingsWin32 *s) {
    int player;
    if (!s) return;
    memset(s, 0, sizeof(*s));
    s->pause_on_focus_loss = 0;
    s->ntsc_frame_lock = 1;
    s->speed_percent = 100;
    s->widescreen = 0;
    s->snapshot_slot = 1;
    for(player=0; player<RNR_LOCAL_PLAYERS; ++player) {
        s->players[player].input_source = RNR_INPUT_SOURCE_KEYBOARD;
        s->players[player].auto_gas = 1;
        copy_keyboard_defaults(s->players[player].bindings,player,0);
        rnr_gamepad_win32_default_bindings(s->players[player].gamepad_bindings);
    }
}

void rnr_frontend_settings_win32_classic(RockNRollRacingFrontendSettingsWin32 *s) {
    if (!s) return;
    rnr_frontend_settings_win32_defaults(s);
    copy_keyboard_defaults(s->players[0].bindings,0,1);
    resolve_player2_defaults(s);
}

static const wchar_t *input_section(int player) {
    return player==0 ? L"Input" : L"Input2";
}

static void load_player(RockNRollRacingPlayerInputWin32 *p,int player,const wchar_t *path) {
    int i, j, invalid=0;
    const wchar_t *section=input_section(player);
    wchar_t key[32];
    int source=GetPrivateProfileIntW(section,L"Source",-1,path);
    if(source>=RNR_INPUT_SOURCE_KEYBOARD && source<=RNR_INPUT_SOURCE_GAMEPAD_2)
        p->input_source=source;
    p->auto_gas=GetPrivateProfileIntW(section,L"AutoGas",1,path)!=0;
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++){
        _snwprintf_s(key,32,_TRUNCATE,L"Action%d",i);
        p->bindings[i]=(UINT)GetPrivateProfileIntW(section,key,(int)p->bindings[i],path);
        _snwprintf_s(key,32,_TRUNCATE,L"GamepadAction%d",i);
        p->gamepad_bindings[i]=GetPrivateProfileIntW(section,key,p->gamepad_bindings[i],path);
        if(p->gamepad_bindings[i]<RNR_GAMEPAD_DPAD_UP||
           p->gamepad_bindings[i]>RNR_GAMEPAD_CONTROL_LAST)
            invalid=1;
        for(j=0;j<i;j++)
            if(p->gamepad_bindings[j]==p->gamepad_bindings[i])invalid=1;
    }
    if(!keyboard_bindings_are_valid(p->bindings))
        copy_keyboard_defaults(p->bindings,player,0);
    if(invalid)rnr_gamepad_win32_default_bindings(p->gamepad_bindings);
}

void rnr_frontend_settings_win32_load(RockNRollRacingFrontendSettingsWin32 *s,
                                          const wchar_t *path) {
    int player;
    if (!s) return;
    rnr_frontend_settings_win32_defaults(s);
    if (!path || !*path) return;
    s->integer_scale=GetPrivateProfileIntW(L"General",L"IntegerScale",0,path);
    s->pause_on_focus_loss=GetPrivateProfileIntW(L"General",L"PauseOnFocusLoss",0,path)!=0;
    s->auto_run_on_load=GetPrivateProfileIntW(L"General",L"AutoRunOnLoad",0,path)!=0;
    s->fullscreen_on_play=GetPrivateProfileIntW(
        L"General",L"FullScreenOnPlay",0,path)!=0;
    s->show_fps_counter=GetPrivateProfileIntW(
        L"General",L"ShowFpsCounter",0,path)!=0;
    s->ntsc_frame_lock=GetPrivateProfileIntW(
        L"General",L"NtscFrameLock",1,path)!=0;
    s->career_circuit=GetPrivateProfileIntW(L"Career",L"Circuit",0,path);
    if(s->career_circuit<0 || s->career_circuit>4)s->career_circuit=0;
    s->speed_percent=speed_options[speed_index(
        GetPrivateProfileIntW(L"Career",L"HumanSpeedPercent",100,path))];
    s->jet_skips=GetPrivateProfileIntW(L"Career",L"JetSkips",0,path);
    if(s->jet_skips<2 || s->jet_skips>6)s->jet_skips=0;
    s->widescreen=0;
    s->snapshot_slot=GetPrivateProfileIntW(
        L"General",L"SnapshotSlot",1,path);
    s->welcome_shown=GetPrivateProfileIntW(
        L"General",L"WelcomeShown",
        GetPrivateProfileIntW(L"General",L"GettingStartedShown",0,path),
        path)!=0;
    if(s->integer_scale<0||s->integer_scale>4)s->integer_scale=0;
    if(s->snapshot_slot<1||s->snapshot_slot>5)s->snapshot_slot=1;
    for(player=0; player<RNR_LOCAL_PLAYERS; ++player)
        load_player(&s->players[player],player,path);
    if(s->players[0].input_source==s->players[1].input_source)
        s->players[1].input_source=RNR_INPUT_SOURCE_KEYBOARD;
    resolve_player2_defaults(s);
}

static int write_int(const wchar_t *section,const wchar_t *key,int value,const wchar_t *path){
    wchar_t text[32]; _snwprintf_s(text,32,_TRUNCATE,L"%d",value);
    return WritePrivateProfileStringW(section,key,text,path)!=0;
}
int rnr_frontend_settings_win32_save(const RockNRollRacingFrontendSettingsWin32 *s,
                                         const wchar_t *path) {
    int player,i,ok=1; wchar_t key[32];
    if(!s||!path||!*path)return 0;
    ok&=write_int(L"General",L"IntegerScale",s->integer_scale,path);
    ok&=write_int(L"General",L"PauseOnFocusLoss",s->pause_on_focus_loss,path);
    ok&=write_int(L"General",L"AutoRunOnLoad",s->auto_run_on_load,path);
    ok&=write_int(L"General",L"FullScreenOnPlay",s->fullscreen_on_play,path);
    ok&=write_int(L"General",L"ShowFpsCounter",s->show_fps_counter,path);
    ok&=write_int(L"General",L"NtscFrameLock",s->ntsc_frame_lock,path);
    ok&=write_int(L"Career",L"Circuit",s->career_circuit,path);
    ok&=write_int(L"Career",L"HumanSpeedPercent",s->speed_percent,path);
    ok&=write_int(L"Career",L"JetSkips",s->jet_skips,path);
    ok&=WritePrivateProfileStringW(L"Display",L"Widescreen",NULL,path)!=0;
    ok&=write_int(L"General",L"SnapshotSlot",s->snapshot_slot,path);
    ok&=write_int(L"General",L"WelcomeShown",s->welcome_shown,path);
    ok&=WritePrivateProfileStringW(
        L"General",L"GettingStartedShown",NULL,path)!=0;
    for(player=0;player<RNR_LOCAL_PLAYERS;player++) {
        const wchar_t *section=input_section(player);
        const RockNRollRacingPlayerInputWin32 *p=&s->players[player];
        ok&=write_int(section,L"Source",p->input_source,path);
        ok&=write_int(section,L"AutoGas",p->auto_gas,path);
        for(i=0;i<RNR_WIN_BINDING_COUNT;i++){
            _snwprintf_s(key,32,_TRUNCATE,L"Action%d",i);
            ok&=write_int(section,key,(int)p->bindings[i],path);
            _snwprintf_s(key,32,_TRUNCATE,L"GamepadAction%d",i);
            ok&=write_int(section,key,p->gamepad_bindings[i],path);
        }
    }
    (void)WritePrivateProfileStringW(NULL,NULL,NULL,path);
    return ok;
}

uint16_t rnr_frontend_settings_win32_input(
    const RockNRollRacingPlayerInputWin32 *s, UINT key) {
    static const uint16_t mask[] = {RNR_INPUT_UP,RNR_INPUT_DOWN,
        RNR_INPUT_LEFT,RNR_INPUT_RIGHT,RNR_INPUT_B,RNR_INPUT_A,
        RNR_INPUT_Y,RNR_INPUT_X,RNR_INPUT_L,RNR_INPUT_R,
        RNR_INPUT_START,RNR_INPUT_SELECT};
    int i; if(!s)return 0;
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++)if(s->bindings[i]==key)return mask[i];
    return 0;
}
const wchar_t *rnr_frontend_settings_win32_action_name(int a){
    static const wchar_t *n[]={L"D-pad Up",L"D-pad Down",L"D-pad Left",L"D-pad Right",
        L"B Button",L"A Button",L"Y Button",L"X Button",L"L Button",L"R Button",
        L"Start Button",L"Select Button"};
    return a>=0&&a<RNR_WIN_BINDING_COUNT?n[a]:L"Unknown";
}
void rnr_frontend_settings_win32_key_name(UINT key,wchar_t *text,size_t cap){
    UINT scan; LONG param; if(!text||!cap)return; text[0]=0;
    scan=MapVirtualKeyW(key,MAPVK_VK_TO_VSC); param=(LONG)(scan<<16);
    if(key==VK_LEFT||key==VK_RIGHT||key==VK_UP||key==VK_DOWN)param|=1L<<24;
    if(!GetKeyNameTextW(param,text,(int)cap))_snwprintf(text,cap,L"VK %u",key);
    text[cap-1]=0;
}

int rnr_frontend_toggle_gas(RockNRollRacingPlayerInputWin32 *player,
                            const RockNRollRacingGamepadInputWin32 *pad, int *previous) {
    int down = pad && rnr_gamepad_win32_connected(pad) &&
        SDL_GetGamepadButton(pad->handle, SDL_GAMEPAD_BUTTON_LEFT_STICK);
    int click = down && !*previous;
    *previous = down;
    if (!click) return 0;
    /* An explicitly remapped L3 always wins over the shortcut. */
    for (int i = 0; i < RNR_WIN_BINDING_COUNT; i++)
        if (player->gamepad_bindings[i] == RNR_GAMEPAD_LEFT_STICK_BUTTON) return 0;
    player->auto_gas = !player->auto_gas;
    return 1;
}

static RockNRollRacingGamepadInputWin32 *selected_pad(DialogContext *c){
    const int source=c->value.players[c->player].input_source;
    if(!c->gamepads || source<1 || source>RNR_GAMEPAD_SLOTS)return NULL;
    return &c->gamepads->slots[source-1];
}

static void set_controls_status(DialogContext *c,const wchar_t *text){
    if(!c||!c->controller_status)return;
    SetWindowTextW(c->controller_status,text?text:L"");
    NotifyWinEvent(EVENT_OBJECT_VALUECHANGE,c->controller_status,
                   OBJID_CLIENT,CHILDID_SELF);
}

static void update_controls_status(DialogContext *c){
    wchar_t text[384];int source;
    if(!c||!c->source||!c->controller_status)return;
    source=(int)SendMessageW(c->source,CB_GETCURSEL,0,0);
    if(source!=RNR_INPUT_SOURCE_KEYBOARD){
        if(rnr_gamepad_win32_connected(selected_pad(c)))
            _snwprintf(text,384,L"Gamepad %d is connected (%s).",source,
                       rnr_gamepad_win32_name(selected_pad(c)));
        else
            _snwprintf(text,384,L"Gamepad %d is disconnected. Player %d can use their keyboard keys until it connects.",
                       source,c->player+1);
    }else{
        wcscpy_s(text,384,L"Both players can use the keyboard. Each player needs a different set of keys.");
    }
    text[383]=L'\0';set_controls_status(c,text);
}

static void refresh_control_bindings(DialogContext *c){
    int i;int source;int gamepad_connected;wchar_t name[192];
    if(!c||!c->source)return;
    source=(int)SendMessageW(c->source,CB_GETCURSEL,0,0);
    gamepad_connected=rnr_gamepad_win32_connected(selected_pad(c));
    SetWindowTextW(c->assigned_header,source==RNR_INPUT_SOURCE_KEYBOARD?
                   L"Current key - choose to change":L"Assigned input");
    ShowWindow(c->change_header,source!=RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    ShowWindow(c->keyboard_help_group,source==RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    ShowWindow(c->keyboard_help_text,source==RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    ShowWindow(c->gamepad_help_group,source!=RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    ShowWindow(c->gamepad_help_text,source!=RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++){
        ShowWindow(c->controls[i],source==RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
        ShowWindow(c->gamepad_assignments[i],source!=RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
        ShowWindow(c->gamepad_changes[i],source!=RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
        if(source==RNR_INPUT_SOURCE_KEYBOARD){
            rnr_frontend_settings_win32_key_name(c->value.players[c->player].bindings[i],name,
                                                     sizeof(name)/sizeof(name[0]));
            SetWindowTextW(c->controls[i],name);
            EnableWindow(c->controls[i],c->keyboard_capture_action<0);
        }else{
            rnr_gamepad_win32_control_display_name(
                selected_pad(c),c->value.players[c->player].gamepad_bindings[i],name,
                sizeof(name)/sizeof(name[0]));
            SetWindowTextW(c->gamepad_assignments[i],name);
            EnableWindow(c->gamepad_changes[i],gamepad_connected&&c->capture_action<0);
        }
    }
    ShowWindow(c->accessible_defaults,source==RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    ShowWindow(c->classic_defaults,source==RNR_INPUT_SOURCE_KEYBOARD&&c->player==0?SW_SHOW:SW_HIDE);
    ShowWindow(c->gamepad_defaults,source!=RNR_INPUT_SOURCE_KEYBOARD?SW_SHOW:SW_HIDE);
    EnableWindow(c->accessible_defaults,source==RNR_INPUT_SOURCE_KEYBOARD&&
                 c->keyboard_capture_action<0);
    EnableWindow(c->classic_defaults,source==RNR_INPUT_SOURCE_KEYBOARD&&
                 c->keyboard_capture_action<0);
    EnableWindow(c->gamepad_defaults,source!=RNR_INPUT_SOURCE_KEYBOARD&&c->capture_action<0);
    EnableWindow(c->source,c->capture_action<0&&c->keyboard_capture_action<0);
    EnableWindow(c->player_selector,c->capture_action<0&&c->keyboard_capture_action<0);
    EnableWindow(c->auto_gas,c->capture_action<0&&c->keyboard_capture_action<0);
    if(c->capture_action<0&&c->keyboard_capture_action<0)update_controls_status(c);
}

static void select_player(DialogContext *c,int player){
    c->player=player;
    SendMessageW(c->player_selector,CB_SETCURSEL,player,0);
    SendMessageW(c->source,CB_SETCURSEL,c->value.players[player].input_source,0);
    SetWindowTextW(c->auto_gas,player==0?L"Auto gas for Player 1":L"Auto gas for Player 2");
    SendMessageW(c->auto_gas,BM_SETCHECK,c->value.players[player].auto_gas?BST_CHECKED:BST_UNCHECKED,0);
    refresh_control_bindings(c);
}

static int validate_players(HWND w,DialogContext *c){
    int player,i,j;
    if(c->value.players[0].input_source!=RNR_INPUT_SOURCE_KEYBOARD &&
       c->value.players[0].input_source==c->value.players[1].input_source){
        MessageBoxW(w,L"Choose a different gamepad for each player, or use the keyboard.",
                    L"Controls",MB_OK|MB_ICONWARNING);
        SetFocus(c->source);
        return 0;
    }
    for(player=0;player<RNR_LOCAL_PLAYERS;player++){
        RockNRollRacingPlayerInputWin32 *p=&c->value.players[player];
        for(i=0;i<RNR_WIN_BINDING_COUNT;i++){
            /* Keyboard fallback must also be distinct when one or both pads disconnect. */
            int bad_key=player==1 && key_bound(c->value.players[0].bindings,p->bindings[i]);
            int bad_button=0;
            for(j=0;j<i;j++){
                if(p->bindings[j]==p->bindings[i])bad_key=1;
                if(p->gamepad_bindings[j]==p->gamepad_bindings[i])bad_button=1;
            }
            if(bad_key || bad_button){
                if(bad_key)p->input_source=RNR_INPUT_SOURCE_KEYBOARD;
                else if(p->input_source==RNR_INPUT_SOURCE_KEYBOARD)
                    p->input_source=RNR_INPUT_SOURCE_GAMEPAD;
                select_player(c,player);
                MessageBoxW(w,bad_key?
                    L"Each key can control only one action across both players. Change the highlighted key.":
                    L"Each gamepad button can control only one action. Change the highlighted binding.",
                    L"Controls",MB_OK|MB_ICONWARNING);
                SetFocus(bad_key?c->controls[i]:c->gamepad_changes[i]);
                return 0;
            }
        }
    }
    return 1;
}

static void cancel_gamepad_capture(HWND window,DialogContext *c,const wchar_t *message){
    if(!c||c->capture_action<0)return;
    KillTimer(window,ID_GAMEPAD_CAPTURE_TIMER);
    c->capture_action=-1;c->capture_wait_for_neutral=0;
    EnableWindow(GetDlgItem(window,ID_CONTROLS_APPLY),TRUE);
    refresh_control_bindings(c);
    if(message)set_controls_status(c,message);
}

static void start_gamepad_capture(HWND window,DialogContext *c,int action){
    wchar_t message[256];int i;
    if(!c||action<0||action>=RNR_WIN_BINDING_COUNT)return;
    if(!rnr_gamepad_win32_connected(selected_pad(c))){
        set_controls_status(c,L"Connect a gamepad before changing a gamepad assignment.");
        return;
    }
    c->capture_action=action;c->capture_wait_for_neutral=1;
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++)EnableWindow(c->gamepad_changes[i],FALSE);
    EnableWindow(c->player_selector,FALSE);
    EnableWindow(c->auto_gas,FALSE);
    EnableWindow(c->source,FALSE);EnableWindow(c->gamepad_defaults,FALSE);
    EnableWindow(GetDlgItem(window,ID_CONTROLS_APPLY),FALSE);
    _snwprintf(message,256,L"Release all gamepad controls, then press the control for %s. Escape cancels.",
               rnr_frontend_settings_win32_action_name(action));
    message[255]=L'\0';set_controls_status(c,message);
    SetTimer(window,ID_GAMEPAD_CAPTURE_TIMER,16,NULL);
}

static void cancel_keyboard_capture(HWND window,DialogContext *c,const wchar_t *message){
    int action;
    if(!c||c->keyboard_capture_action<0)return;
    action=c->keyboard_capture_action;c->keyboard_capture_action=-1;
    EnableWindow(GetDlgItem(window,ID_CONTROLS_APPLY),TRUE);
    refresh_control_bindings(c);
    if(message)set_controls_status(c,message);
    SetFocus(c->controls[action]);
}

static void start_keyboard_capture(HWND window,DialogContext *c,int action){
    wchar_t message[256];int i;
    if(!c||action<0||action>=RNR_WIN_BINDING_COUNT)return;
    if(c->keyboard_capture_action>=0)return;
    c->keyboard_capture_action=action;
    for(i=0;i<RNR_WIN_BINDING_COUNT;i++)EnableWindow(c->controls[i],FALSE);
    EnableWindow(c->controls[action],TRUE);
    SetWindowTextW(c->controls[action],L"Press a key...");
    EnableWindow(c->player_selector,FALSE);
    EnableWindow(c->auto_gas,FALSE);
    EnableWindow(c->source,FALSE);EnableWindow(c->accessible_defaults,FALSE);
    EnableWindow(c->classic_defaults,FALSE);
    EnableWindow(GetDlgItem(window,ID_CONTROLS_APPLY),FALSE);
    _snwprintf(message,256,L"Press the new keyboard key for %s. Escape cancels.",
               rnr_frontend_settings_win32_action_name(action));
    message[255]=L'\0';set_controls_status(c,message);
    SetFocus(c->controls[action]);
}

static LRESULT CALLBACK settings_proc(HWND w,UINT msg,WPARAM wp,LPARAM lp){
    DialogContext *c=(DialogContext*)GetWindowLongPtrW(w,GWLP_USERDATA);
    switch(msg){
    case WM_NCCREATE:
        SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)((CREATESTRUCTW*)lp)->lpCreateParams);
        return TRUE;
    case WM_CREATE:{
        int i; wchar_t t[48]; HWND scale,circuit,speed,shortcuts;
        c=(DialogContext*)GetWindowLongPtrW(w,GWLP_USERDATA);
        SetWindowTextW(w,SETTINGS_TITLE);
        set_font(CreateWindowW(L"BUTTON",L"General",WS_CHILD|WS_VISIBLE|BS_GROUPBOX,14,12,512,112,w,NULL,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Start a valid ROM automatically when the launcher opens",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_AUTOCHECKBOX,32,42,455,24,w,(HMENU)ID_AUTO_RUN,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Pause the game when the app loses keyboard focus",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_AUTOCHECKBOX,32,76,455,24,w,(HMENU)ID_PAUSE_FOCUS,NULL,NULL));

        set_font(CreateWindowW(L"BUTTON",L"Display",WS_CHILD|WS_VISIBLE|BS_GROUPBOX,14,134,512,172,w,NULL,NULL,NULL));
        set_font(CreateWindowW(L"STATIC",L"Game image scale:",WS_CHILD|WS_VISIBLE,32,166,150,22,w,NULL,NULL,NULL));
        scale=CreateWindowExW(0,L"COMBOBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|CBS_DROPDOWNLIST,190,162,180,160,w,(HMENU)ID_SCALE,NULL,NULL);
        set_font(scale);
        SendMessageW(scale,CB_ADDSTRING,0,(LPARAM)L"Automatic (fit window)");
        for(i=1;i<=4;i++){_snwprintf(t,32,L"%dx integer scale",i);SendMessageW(scale,CB_ADDSTRING,0,(LPARAM)t);}
        SendMessageW(scale,CB_SETCURSEL,c->value.integer_scale,0);
        set_font(CreateWindowW(L"BUTTON",L"Use full screen when Play starts",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_AUTOCHECKBOX,32,202,320,24,w,(HMENU)ID_FULLSCREEN_SETTING,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Show live FPS counter in the game title bar",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_AUTOCHECKBOX,32,234,390,24,w,(HMENU)ID_FPS_COUNTER,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Lock game speed to natural NTSC (60.0988 FPS)",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_AUTOCHECKBOX,32,266,410,24,w,(HMENU)ID_NTSC_FRAME_LOCK,NULL,NULL));

        set_font(CreateWindowW(L"BUTTON",L"Career races",WS_CHILD|WS_VISIBLE|BS_GROUPBOX,
                               14,316,512,128,w,NULL,NULL,NULL));
        set_font(CreateWindowW(L"STATIC",L"Next race on this planet",WS_CHILD|WS_VISIBLE,
                               32,346,155,22,w,NULL,NULL,NULL));
        circuit=CreateWindowExW(0,L"COMBOBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|CBS_DROPDOWNLIST,
                                190,342,180,160,w,(HMENU)ID_CAREER_CIRCUIT,NULL,NULL);
        set_font(circuit);
        SendMessageW(circuit,CB_ADDSTRING,0,(LPARAM)L"Original schedule");
        for(i=1;i<=4;i++){
            _snwprintf_s(t,32,_TRUNCATE,L"Circuit %d",i);
            SendMessageW(circuit,CB_ADDSTRING,0,(LPARAM)t);
        }
        SendMessageW(circuit,CB_SETCURSEL,c->value.career_circuit,0);
        set_font(CreateWindowW(L"STATIC",L"Human speed limit",WS_CHILD|WS_VISIBLE,
                               32,380,155,22,w,NULL,NULL,NULL));
        speed=CreateWindowExW(0,L"COMBOBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|CBS_DROPDOWNLIST,
                              190,376,180,130,w,(HMENU)ID_HUMAN_SPEED,NULL,NULL);
        set_font(speed);
        for(i=0;i<(int)(sizeof(speed_options)/sizeof(speed_options[0]));++i){
            _snwprintf_s(t,32,_TRUNCATE,L"%d%%%s",speed_options[i],
                         speed_options[i]==100?L" (original)":L"");
            SendMessageW(speed,CB_ADDSTRING,0,(LPARAM)t);
        }
        SendMessageW(speed,CB_SETCURSEL,speed_index(c->value.speed_percent),0);
        set_font(CreateWindowW(L"STATIC",L"Shortcuts",WS_CHILD|WS_VISIBLE,32,414,155,22,w,NULL,NULL,NULL));
        shortcuts=CreateWindowExW(0,L"COMBOBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|CBS_DROPDOWNLIST,
                                  190,410,306,190,w,(HMENU)ID_JET_SKIPS,NULL,NULL);
        set_font(shortcuts);
        for(i=0;i<SHORTCUT_COUNT;++i){
            _snwprintf_s(t,48,_TRUNCATE,L"Jet-assisted (skip up to %d checkpoints)",shortcut_options[i]);
            SendMessageW(shortcuts,CB_ADDSTRING,0,(LPARAM)(i?t:L"Original"));
            if(c->value.jet_skips==shortcut_options[i])SendMessageW(shortcuts,CB_SETCURSEL,i,0);
        }
        set_font(CreateWindowW(L"BUTTON",L"Apply",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_DEFPUSHBUTTON,350,460,80,30,w,(HMENU)ID_APPLY,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Close",WS_CHILD|WS_VISIBLE|WS_TABSTOP,440,460,80,30,w,(HMENU)ID_CANCEL,NULL,NULL));
        SendDlgItemMessageW(w,ID_PAUSE_FOCUS,BM_SETCHECK,c->value.pause_on_focus_loss?BST_CHECKED:BST_UNCHECKED,0);
        SendDlgItemMessageW(w,ID_AUTO_RUN,BM_SETCHECK,c->value.auto_run_on_load?BST_CHECKED:BST_UNCHECKED,0);
        SendDlgItemMessageW(w,ID_FULLSCREEN_SETTING,BM_SETCHECK,
            c->value.fullscreen_on_play?BST_CHECKED:BST_UNCHECKED,0);
        SendDlgItemMessageW(w,ID_FPS_COUNTER,BM_SETCHECK,
            c->value.show_fps_counter?BST_CHECKED:BST_UNCHECKED,0);
        SendDlgItemMessageW(w,ID_NTSC_FRAME_LOCK,BM_SETCHECK,
            c->value.ntsc_frame_lock?BST_CHECKED:BST_UNCHECKED,0);
        return 0;}
    case WM_COMMAND:
        if(!c)break;
        switch(LOWORD(wp)){
        case ID_APPLY: {
            int circuit=(int)SendDlgItemMessageW(w,ID_CAREER_CIRCUIT,CB_GETCURSEL,0,0);
            int limit=(int)SendDlgItemMessageW(w,ID_HUMAN_SPEED,CB_GETCURSEL,0,0);
            int shortcut=(int)SendDlgItemMessageW(w,ID_JET_SKIPS,CB_GETCURSEL,0,0);
            if(circuit<0 || circuit>4 || limit<0 || shortcut<0 || shortcut>=SHORTCUT_COUNT ||
               limit>=(int)(sizeof(speed_options)/sizeof(speed_options[0])))return 0;
            c->value.career_circuit=circuit;
            c->value.speed_percent=speed_options[limit];
            c->value.jet_skips=shortcut_options[shortcut];
            c->value.integer_scale=(int)SendDlgItemMessageW(w,ID_SCALE,CB_GETCURSEL,0,0);
            c->value.pause_on_focus_loss=SendDlgItemMessageW(w,ID_PAUSE_FOCUS,BM_GETCHECK,0,0)==BST_CHECKED;
            c->value.auto_run_on_load=SendDlgItemMessageW(w,ID_AUTO_RUN,BM_GETCHECK,0,0)==BST_CHECKED;
            c->value.fullscreen_on_play=SendDlgItemMessageW(
                w,ID_FULLSCREEN_SETTING,BM_GETCHECK,0,0)==BST_CHECKED;
            c->value.show_fps_counter=SendDlgItemMessageW(
                w,ID_FPS_COUNTER,BM_GETCHECK,0,0)==BST_CHECKED;
            c->value.ntsc_frame_lock=SendDlgItemMessageW(
                w,ID_NTSC_FRAME_LOCK,BM_GETCHECK,0,0)==BST_CHECKED;
            SendDlgItemMessageW(c->parent,1020,BM_SETCHECK,
                SendDlgItemMessageW(w,ID_FULLSCREEN_SETTING,BM_GETCHECK,0,0),0);
            *c->target=c->value;c->accepted=1;DestroyWindow(w);return 0;}
        case ID_CANCEL:DestroyWindow(w);return 0;
        }break;
    case WM_CLOSE:DestroyWindow(w);return 0;
    }
    return DefWindowProcW(w,msg,wp,lp);
}

static LRESULT CALLBACK controls_proc(HWND w,UINT msg,WPARAM wp,LPARAM lp){
    DialogContext *c=(DialogContext*)GetWindowLongPtrW(w,GWLP_USERDATA);int i;
    switch(msg){
    case WM_NCCREATE:SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)((CREATESTRUCTW*)lp)->lpCreateParams);return TRUE;
    case WM_CREATE:{
        HWND group;HWND label;wchar_t change_label[96];
        c=(DialogContext*)GetWindowLongPtrW(w,GWLP_USERDATA);SetWindowTextW(w,CONTROLS_TITLE);
        group=CreateWindowW(L"BUTTON",L"Active input",WS_CHILD|WS_VISIBLE|BS_GROUPBOX,
                            14,12,712,84,w,NULL,NULL,NULL);set_font(group);
        label=CreateWindowW(L"STATIC",L"Player",WS_CHILD|WS_VISIBLE,
                            30,39,90,22,w,NULL,NULL,NULL);set_font(label);
        c->player_selector=CreateWindowExW(0,L"COMBOBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|CBS_DROPDOWNLIST,
                                  124,35,170,120,w,(HMENU)ID_PLAYER,NULL,NULL);set_font(c->player_selector);
        SendMessageW(c->player_selector,CB_ADDSTRING,0,(LPARAM)L"Player 1");
        SendMessageW(c->player_selector,CB_ADDSTRING,0,(LPARAM)L"Player 2");
        label=CreateWindowW(L"STATIC",L"Device",WS_CHILD|WS_VISIBLE,
                            344,39,80,22,w,NULL,NULL,NULL);set_font(label);
        c->source=CreateWindowExW(0,L"COMBOBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|CBS_DROPDOWNLIST,
                                  438,35,190,160,w,(HMENU)ID_INPUT_SOURCE,NULL,NULL);set_font(c->source);
        SendMessageW(c->source,CB_ADDSTRING,0,(LPARAM)L"Keyboard");
        SendMessageW(c->source,CB_ADDSTRING,0,(LPARAM)L"Gamepad 1");
        SendMessageW(c->source,CB_ADDSTRING,0,(LPARAM)L"Gamepad 2");
        c->controller_status=CreateWindowW(L"STATIC",L"",WS_CHILD|WS_VISIBLE,
                                           30,65,675,20,w,(HMENU)ID_CONTROLLER_STATUS,NULL,NULL);set_font(c->controller_status);
        set_font(CreateWindowW(L"STATIC",L"SNES control",WS_CHILD|WS_VISIBLE,
                               24,108,122,22,w,NULL,NULL,NULL));
        c->assigned_header=CreateWindowW(L"STATIC",L"Assigned input",WS_CHILD|WS_VISIBLE,
                                         158,108,260,22,w,NULL,NULL,NULL);set_font(c->assigned_header);
        c->change_header=CreateWindowW(L"STATIC",L"Change assignment",WS_CHILD|WS_VISIBLE,
                                       438,108,190,22,w,NULL,NULL,NULL);set_font(c->change_header);
        for(i=0;i<RNR_WIN_BINDING_COUNT;i++){
            set_font(CreateWindowW(L"STATIC",rnr_frontend_settings_win32_action_name(i),
                                   WS_CHILD|WS_VISIBLE,24,134+i*28,122,22,w,NULL,NULL,NULL));
            c->controls[i]=CreateWindowW(L"BUTTON",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP,
                                         158,129+i*28,260,25,w,
                                         (HMENU)(INT_PTR)(ID_CONTROL_BASE+i),NULL,NULL);set_font(c->controls[i]);
            c->gamepad_assignments[i]=CreateWindowW(
                L"STATIC",L"",WS_CHILD|SS_LEFT|SS_CENTERIMAGE,
                158,130+i*28,260,24,w,NULL,NULL,NULL);set_font(c->gamepad_assignments[i]);
            _snwprintf(change_label,96,L"Change %s...",
                       rnr_frontend_settings_win32_action_name(i));
            change_label[95]=L'\0';
            c->gamepad_changes[i]=CreateWindowW(
                L"BUTTON",change_label,WS_CHILD|WS_TABSTOP,
                438,129+i*28,190,25,w,
                (HMENU)(INT_PTR)(ID_GAMEPAD_CHANGE_BASE+i),NULL,NULL);set_font(c->gamepad_changes[i]);
        }
        c->keyboard_help_group=CreateWindowW(
            L"BUTTON",L"Changing keyboard keys",WS_CHILD|BS_GROUPBOX,
            438,129,288,112,w,NULL,NULL,NULL);set_font(c->keyboard_help_group);
        c->keyboard_help_text=CreateWindowW(
            L"STATIC",L"Choose the current-key button beside a control, then press the replacement key. Escape cancels. Choose Apply to save all changes.",
            WS_CHILD,454,151,252,70,w,NULL,NULL,NULL);set_font(c->keyboard_help_text);
        group=CreateWindowW(L"BUTTON",L"Defaults",WS_CHILD|WS_VISIBLE|BS_GROUPBOX,
                            14,472,350,72,w,NULL,NULL,NULL);set_font(group);
        c->accessible_defaults=CreateWindowW(L"BUTTON",L"Standard keyboard",WS_CHILD|WS_VISIBLE|WS_TABSTOP,
                                             30,495,150,30,w,(HMENU)ID_CONTROLS_ACCESSIBLE,NULL,NULL);set_font(c->accessible_defaults);
        c->classic_defaults=CreateWindowW(L"BUTTON",L"Classic keyboard",WS_CHILD|WS_VISIBLE|WS_TABSTOP,
                                          192,495,150,30,w,(HMENU)ID_CONTROLS_CLASSIC,NULL,NULL);set_font(c->classic_defaults);
        c->gamepad_defaults=CreateWindowW(L"BUTTON",L"SNES gamepad layout",WS_CHILD|WS_VISIBLE|WS_TABSTOP,
                                          95,495,190,30,w,(HMENU)ID_CONTROLS_GAMEPAD_DEFAULTS,NULL,NULL);set_font(c->gamepad_defaults);
        c->gamepad_help_group=CreateWindowW(L"BUTTON",L"Gamepad behavior",WS_CHILD|BS_GROUPBOX,
                                            380,472,346,72,w,NULL,NULL,NULL);set_font(c->gamepad_help_group);
        c->gamepad_help_text=CreateWindowW(L"STATIC",L"Choose Change, release held controls, then press the new button or direction. Escape cancels capture. Keyboard resumes if the gamepad disconnects.",
                                           WS_CHILD,396,492,312,40,w,NULL,NULL,NULL);set_font(c->gamepad_help_text);
        c->auto_gas=CreateWindowW(L"BUTTON",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_AUTOCHECKBOX,
                                  30,562,165,24,w,(HMENU)ID_AUTO_GAS,NULL,NULL);set_font(c->auto_gas);
        set_font(CreateWindowW(L"STATIC",L"Hold throttle to coast.",WS_CHILD|WS_VISIBLE|SS_CENTERIMAGE,
                               202,562,300,24,w,NULL,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Apply",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_DEFPUSHBUTTON,
                               552,558,82,32,w,(HMENU)ID_CONTROLS_APPLY,NULL,NULL));
        set_font(CreateWindowW(L"BUTTON",L"Cancel",WS_CHILD|WS_VISIBLE|WS_TABSTOP,
                               644,558,82,32,w,(HMENU)ID_CONTROLS_CANCEL,NULL,NULL));
        (void)rnr_gamepad_win32_refresh(c->gamepads,1);
        SetTimer(w,ID_GAMEPAD_REFRESH_TIMER,500,NULL);
        select_player(c,0);return 0;}
    case WM_COMMAND:if(!c)break;switch(LOWORD(wp)){
        case ID_PLAYER:
            if(HIWORD(wp)==CBN_SELCHANGE){
                int player=(int)SendMessageW(c->player_selector,CB_GETCURSEL,0,0);
                if(player>=0 && player<RNR_LOCAL_PLAYERS)select_player(c,player);
            }return 0;
        case ID_INPUT_SOURCE:
            if(HIWORD(wp)==CBN_SELCHANGE){
                c->value.players[c->player].input_source=(int)SendMessageW(c->source,CB_GETCURSEL,0,0);
                refresh_control_bindings(c);
            }return 0;
        case ID_AUTO_GAS:
            if(HIWORD(wp)==BN_CLICKED)
                c->value.players[c->player].auto_gas=SendMessageW(c->auto_gas,BM_GETCHECK,0,0)==BST_CHECKED;
            return 0;
        case ID_CONTROLS_ACCESSIBLE:
        case ID_CONTROLS_CLASSIC:
            copy_keyboard_defaults(c->value.players[c->player].bindings,c->player,
                                   LOWORD(wp)==ID_CONTROLS_CLASSIC);
            resolve_player2_defaults(&c->value);
            refresh_control_bindings(c);
            set_controls_status(c,L"Preset loaded. Check Player 2 before applying. Overlapping keys are reassigned.");
            return 0;
        case ID_CONTROLS_GAMEPAD_DEFAULTS:
            rnr_gamepad_win32_default_bindings(c->value.players[c->player].gamepad_bindings);
            refresh_control_bindings(c);return 0;
        case ID_CONTROLS_APPLY:
            c->value.players[c->player].input_source=(int)SendMessageW(c->source,CB_GETCURSEL,0,0);
            if(!validate_players(w,c))return 0;
            *c->target=c->value;c->accepted=1;DestroyWindow(w);return 0;
        case ID_CONTROLS_CANCEL:KillTimer(w,ID_GAMEPAD_CAPTURE_TIMER);DestroyWindow(w);return 0;
        default:
            if(LOWORD(wp)>=ID_CONTROL_BASE&&
               LOWORD(wp)<ID_CONTROL_BASE+RNR_WIN_BINDING_COUNT){
                start_keyboard_capture(w,c,LOWORD(wp)-ID_CONTROL_BASE);return 0;
            }
            if(LOWORD(wp)>=ID_GAMEPAD_CHANGE_BASE&&
               LOWORD(wp)<ID_GAMEPAD_CHANGE_BASE+RNR_WIN_BINDING_COUNT){
                start_gamepad_capture(w,c,LOWORD(wp)-ID_GAMEPAD_CHANGE_BASE);return 0;
            }
            break;}break;
    case WM_TIMER:
        if(c&&wp==ID_GAMEPAD_REFRESH_TIMER&&c->capture_action<0&&c->keyboard_capture_action<0){
            if(rnr_gamepad_win32_refresh(c->gamepads,1))refresh_control_bindings(c);
            return 0;
        }
        if(c&&wp==ID_GAMEPAD_CAPTURE_TIMER&&c->capture_action>=0){
            int control;
            (void)rnr_gamepad_win32_refresh(c->gamepads,0);
            control=rnr_gamepad_win32_capture_control(selected_pad(c));
            wchar_t status[320];wchar_t assignment[192];int action=c->capture_action;
            if(!rnr_gamepad_win32_connected(selected_pad(c))){
                cancel_gamepad_capture(w,c,L"Gamepad disconnected. Capture cancelled; keyboard gameplay remains available.");return 0;
            }
            if(c->capture_wait_for_neutral){
                if(control==0){
                    c->capture_wait_for_neutral=0;
                    _snwprintf(status,320,L"Press the new gamepad control for %s. Escape cancels.",
                               rnr_frontend_settings_win32_action_name(action));
                    status[319]=L'\0';set_controls_status(c,status);
                }
            }else if(control!=0){
                c->value.players[c->player].gamepad_bindings[action]=control;
                rnr_gamepad_win32_control_display_name(selected_pad(c),control,
                                                           assignment,192);
                cancel_gamepad_capture(w,c,NULL);
                _snwprintf(status,320,L"%s is now assigned to %s. Choose Apply to save.",
                           rnr_frontend_settings_win32_action_name(action),assignment);
                status[319]=L'\0';set_controls_status(c,status);
                SetFocus(c->gamepad_changes[action]);
            }
            return 0;
        }break;
    case WM_CANCEL_GAMEPAD_CAPTURE:
        if(c&&c->capture_action>=0){
            cancel_gamepad_capture(w,c,L"Gamepad assignment capture cancelled.");
            SetFocus(c->gamepad_changes[0]);return 0;
        }break;
    case WM_COMPLETE_KEYBOARD_CAPTURE:
        if(c&&c->keyboard_capture_action>=0){
            wchar_t status[320];wchar_t key_name[96];int action=c->keyboard_capture_action;
            if(keyboard_key_is_reserved((UINT)wp)){
                set_controls_status(c,
                    L"That key is reserved for a launcher shortcut. Press a different key, or Escape to cancel.");
                return 0;
            }
            c->value.players[c->player].bindings[action]=(UINT)wp;
            rnr_frontend_settings_win32_key_name((UINT)wp,key_name,
                                                     sizeof(key_name)/sizeof(key_name[0]));
            cancel_keyboard_capture(w,c,NULL);
            _snwprintf(status,320,L"%s is now assigned to %s. Choose Apply to save.",
                       rnr_frontend_settings_win32_action_name(action),key_name);
            status[319]=L'\0';set_controls_status(c,status);return 0;
        }break;
    case WM_CANCEL_KEYBOARD_CAPTURE:
        if(c&&c->keyboard_capture_action>=0){
            cancel_keyboard_capture(w,c,L"Keyboard assignment capture cancelled.");return 0;
        }break;
    case WM_CLOSE:KillTimer(w,ID_GAMEPAD_CAPTURE_TIMER);DestroyWindow(w);return 0;
    case WM_DESTROY:KillTimer(w,ID_GAMEPAD_CAPTURE_TIMER);KillTimer(w,ID_GAMEPAD_REFRESH_TIMER);return 0;
    }return DefWindowProcW(w,msg,wp,lp);
}

static int run_dialog(HWND parent,HINSTANCE inst,const wchar_t *cls,const wchar_t *title,WNDPROC proc,int width,int height,RockNRollRacingFrontendSettingsWin32 *s,RockNRollRacingGamepadsWin32 *gamepad){
    WNDCLASSW wc;DialogContext c;MSG msg;HWND w;BOOL parent_enabled;int message_result=1;
    memset(&wc,0,sizeof(wc));wc.lpfnWndProc=proc;wc.hInstance=inst;wc.lpszClassName=cls;wc.hCursor=LoadCursor(NULL,IDC_ARROW);wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);RegisterClassW(&wc);
    memset(&msg,0,sizeof(msg));
    memset(&c,0,sizeof(c));c.value=*s;c.target=s;c.parent=parent;c.gamepads=gamepad;
    c.capture_action=-1;c.keyboard_capture_action=-1;
    w=CreateWindowExW(WS_EX_DLGMODALFRAME|WS_EX_CONTROLPARENT,cls,title,WS_OVERLAPPED|WS_CAPTION|WS_SYSMENU|WS_VISIBLE,CW_USEDEFAULT,CW_USEDEFAULT,width,height,parent,NULL,inst,&c);if(!w)return 0;SetWindowTextW(w,title);center_dialog(w,parent);
    parent_enabled=IsWindowEnabled(parent);EnableWindow(parent,FALSE);SetFocus(GetNextDlgTabItem(w,NULL,FALSE));
    while(IsWindow(w)&&(message_result=GetMessageW(&msg,NULL,0,0))>0){
        if(c.capture_action>=0&&msg.message==WM_KEYDOWN&&msg.wParam==VK_ESCAPE){
            SendMessageW(w,WM_CANCEL_GAMEPAD_CAPTURE,0,0);continue;
        }
        if(c.keyboard_capture_action>=0&&msg.message==WM_KEYDOWN){
            if(msg.wParam==VK_ESCAPE)SendMessageW(w,WM_CANCEL_KEYBOARD_CAPTURE,0,0);
            else SendMessageW(w,WM_COMPLETE_KEYBOARD_CAPTURE,msg.wParam,0);
            continue;
        }
        if(msg.message==WM_KEYDOWN&&msg.wParam==VK_ESCAPE){
            DestroyWindow(w);continue;
        }
        if(!IsDialogMessageW(w,&msg)){TranslateMessage(&msg);DispatchMessageW(&msg);}
    }
    if(parent_enabled)EnableWindow(parent,TRUE);
    SetForegroundWindow(parent);
    if(message_result==0)PostQuitMessage((int)msg.wParam);
    return c.accepted;
}
int rnr_frontend_settings_win32_dialog(HWND p,HINSTANCE i,RockNRollRacingFrontendSettingsWin32 *s){return run_dialog(p,i,SETTINGS_CLASS,SETTINGS_TITLE,settings_proc,560,550,s,NULL);}
int rnr_frontend_controls_win32_dialog(HWND p,HINSTANCE i,RockNRollRacingFrontendSettingsWin32 *s,RockNRollRacingGamepadsWin32 *gamepad){return run_dialog(p,i,CONTROLS_CLASS,CONTROLS_TITLE,controls_proc,760,640,s,gamepad);}
