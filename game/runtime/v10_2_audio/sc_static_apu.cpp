#include "sc_static_apu.h"
#include "sc_audio_clock_profile.h"
#include "static_snes.hpp"
#include "dsp/project_static_dsp.h"
#include <cstdio>
#include <cstring>
namespace SC_STATIC_SNES { CPU cpu; }
namespace {
constexpr size_t kScratchSamples=16384u;
constexpr uint64_t kFnvOffset=UINT64_C(1469598103934665603);
constexpr uint64_t kFnvPrime=UINT64_C(1099511628211);
short g_samples[kScratchSamples];
uint8_t g_sample_known[kScratchSamples/2u];
js_dsp_v10_33 g_dsp{};
SCStaticAudioSink g_sink=nullptr;
void *g_sink_context=nullptr;
SCStaticTraceCallbacks g_trace={nullptr,nullptr,nullptr,nullptr,nullptr};
uint64_t g_master=0,g_cycles=0,g_pcm_frames=0;
uint64_t g_pcm_known_frames=0,g_pcm_unknown_frames=0;
uint64_t g_sync_calls=0,g_rendezvous_hash=kFnvOffset;
uint64_t g_cpu_port_event_count=0,g_cpu_port_event_hash=kFnvOffset;
uint32_t g_phase_remainder=0,g_max_sync_master_delta=0,g_first_sync_master_delta=0,g_max_followup_sync_master_delta=0;
uint16_t g_current_instruction_pc=0xffc0u;
uint32_t g_code_write_barriers=0;
uint64_t g_sdsp_primitive_steps=0,g_sdsp_primitive_hash=kFnvOffset;
uint64_t g_sdsp_brr_steps=0,g_sdsp_brr_hash=kFnvOffset;
uint8_t g_sdsp_static_failed=0,g_sdsp_fail_phase=0;
uint32_t g_sdsp_fail_reason=0;
bool g_program_started=false;
int g_acquired=0;
struct ApuSnapshotHeader {
  char magic[8]; uint32_t version,smp_size,aram_size,known_size,dsp_size;
  uint8_t cpu_registers[4];
  uint64_t master,cycles,pcm_frames,sync_calls,rendezvous_hash;
  uint64_t pcm_known_frames,pcm_unknown_frames;
  uint64_t cpu_port_event_count,cpu_port_event_hash;
  uint32_t phase_remainder,max_sync_master_delta,first_sync_master_delta;
  uint32_t max_followup_sync_master_delta,current_instruction_pc,code_write_barriers;
  uint64_t sdsp_primitive_steps,sdsp_primitive_hash,sdsp_brr_steps,sdsp_brr_hash;
  uint32_t sdsp_fail_reason;
  uint8_t sdsp_static_failed,sdsp_fail_phase,program_started;
};
#include "smp/sc_smp_aot_code_bitmap.inc"
void copy_error(char *out, size_t cap, const char *text) {
  if (!out || !cap) return;
  /* The successful path runs at every CPU/audio synchronization point. */
  if (!text || !*text) { out[0] = '\0'; return; }
  std::snprintf(out, cap, "%s", text);
}
uint64_t mix8(uint64_t h,uint8_t v){h^=v;return h*kFnvPrime;}
uint64_t mix32(uint64_t h,uint32_t v){for(unsigned i=0;i<4u;++i)h=mix8(h,(uint8_t)(v>>(i*8u)));return h;}
uint64_t mix64(uint64_t h,uint64_t v){for(unsigned i=0;i<8u;++i)h=mix8(h,(uint8_t)(v>>(i*8u)));return h;}
// FNV-1a over zero bytes is multiplication by a fixed power of the prime.
// Fold only the known zero suffix, preserving the full 64-bit snapshot hash.
constexpr uint64_t kFnvPrime2 = kFnvPrime * kFnvPrime;
constexpr uint64_t kFnvPrime4 = kFnvPrime2 * kFnvPrime2;
uint64_t mix_cycles(uint64_t h, uint32_t cycles) {
  return cycles < 256u ? (h ^ cycles) * kFnvPrime4 : mix32(h, cycles);
}
uint64_t mix_brr_count(uint64_t h, uint64_t count) {
  return count <= UINT32_MAX ? mix32(h, (uint32_t)count) * kFnvPrime4 : mix64(h, count);
}
bool is_code_byte(uint16_t address){return(sc_smp_aot_code_bitmap[address>>3]&(uint8)(1u<<(address&7u)))!=0u;}
uint8_t timer_enable_mask(){return (SC_STATIC_SNES::smp.timer0.enable?1u:0u)|(SC_STATIC_SNES::smp.timer1.enable?2u:0u)|(SC_STATIC_SNES::smp.timer2.enable?4u:0u);}
template <typename TimerT> void mix_timer(uint64_t &h,const TimerT &timer){h=mix8(h,timer.target);h=mix8(h,timer.stage1_ticks);h=mix8(h,timer.stage2_ticks);h=mix8(h,timer.stage3_ticks);}
template <typename TimerT> void store_timer(uint8_t *target,uint8_t *stage1,uint8_t *stage2,uint8_t *stage3,unsigned index,const TimerT &timer){target[index]=timer.target;stage1[index]=timer.stage1_ticks;stage2[index]=timer.stage2_ticks;stage3[index]=timer.stage3_ticks;}
void drain_samples(){
  size_t frames;
  while((frames=js_dsp_v10_33_pcm_read_with_knownness(&g_dsp,g_samples,g_sample_known,kScratchSamples/2u))!=0u){
   for(size_t i=0;i<frames;i++){
    if(g_sink) g_sink(g_sink_context,g_samples[i*2u],g_samples[i*2u+1u]);
    if(g_sample_known[i])++g_pcm_known_frames;else ++g_pcm_unknown_frames;
    ++g_pcm_frames;
   }
  }
}
void record_rendezvous(uint64_t master,uint64_t target_cycles,uint64_t master_delta){
  const uint32_t bounded_delta=(uint32_t)(master_delta>UINT32_MAX?UINT32_MAX:master_delta);
  if(g_sync_calls==0u)g_first_sync_master_delta=bounded_delta;
  else if(master_delta>g_max_followup_sync_master_delta)g_max_followup_sync_master_delta=bounded_delta;
  ++g_sync_calls;
  if(master_delta>g_max_sync_master_delta)g_max_sync_master_delta=bounded_delta;
  uint64_t h=g_rendezvous_hash;
  h=mix64(h,master);h=mix64(h,target_cycles);h=mix32(h,g_phase_remainder);
  h=mix32(h,(uint32_t)SC_STATIC_SNES::smp.clock);
  h=mix8(h,js_dsp_v10_33_phase(&g_dsp));
  h=mix8(h,timer_enable_mask());
  mix_timer(h,SC_STATIC_SNES::smp.timer0);
  mix_timer(h,SC_STATIC_SNES::smp.timer1);
  mix_timer(h,SC_STATIC_SNES::smp.timer2);
  g_rendezvous_hash=h;
}
void record_cpu_port(uint8_t direction,uint64_t master,unsigned port,uint8_t value){
  ++g_cpu_port_event_count;
  uint64_t h=g_cpu_port_event_hash;
  h=mix8(h,direction);h=mix8(h,(uint8_t)port);h=mix8(h,value);
  h=mix64(h,master);h=mix64(h,g_cycles);h=mix32(h,g_phase_remainder);
  h=mix32(h,(uint32_t)SC_STATIC_SNES::smp.clock);
  g_cpu_port_event_hash=h;
}
int fail_message(char *error,size_t cap){
  const auto &s=SC_STATIC_SNES::smp;
  char text[224];
  const char *reason=s.sc_aot_fail_reason_value==1u?"unknown exact S-SMP PC":
    s.sc_aot_fail_reason_value==2u?"S-SMP opcode mismatch":
    s.sc_aot_fail_reason_value==3u?"unemitted S-SMP opcode":
    s.sc_aot_fail_reason_value==4u?"write to statically compiled S-SMP code":
    s.sc_aot_fail_reason_value==5u?"unknown ARAM read":"static S-SMP AOT failure";
  std::snprintf(text,sizeof(text),"%s: PC=%04X expected=%02X actual=%02X",reason,
    (unsigned)s.sc_aot_fail_pc_value,(unsigned)s.sc_aot_expected_opcode,(unsigned)s.sc_aot_actual_opcode);
  copy_error(error,cap,text);return 0;
}
int fail_dsp_message(char *error,size_t cap){
  char text[224];
  std::snprintf(text,sizeof(text),
    "Static S-DSP failure: reason=%u phase=%u ARAM=%04X known=%u",
    (unsigned)g_sdsp_fail_reason,(unsigned)g_sdsp_fail_phase,
    (unsigned)g_dsp.last_aram_address,(unsigned)g_dsp.last_aram_known);
  copy_error(error,cap,text);return 0;
}
/* Game-owned audio bytes always come from the live ROM-uploaded ARAM image.
 * This component supplies only S-SMP/S-DSP hardware execution and PCM
 * transport. Its generated exact-PC authority is replaced atomically with the
 * code bitmap and finite opcode dispatcher. */
int sync_impl(uint64_t master,char *error,size_t cap){
  if(!g_acquired){copy_error(error,cap,"Static S-SMP AOT is not acquired.");return 0;}
  if(master<g_master){copy_error(error,cap,"Static S-SMP AOT master clock moved backwards.");return 0;}
  if(SC_STATIC_SNES::smp.sc_aot_failed_value)return fail_message(error,cap);
  if(g_sdsp_static_failed)return fail_dsp_message(error,cap);
  const uint64_t master_delta=master-g_master;
  constexpr uint32_t num=SC_AUDIO_CLOCK_RATIO_NUMERATOR, den=SC_AUDIO_CLOCK_RATIO_DENOMINATOR;
  uint64_t delta;
  // A normal bus interval is at most a few hundred clocks. Compute the
  // same quotient and remainder with one 32-bit divide on this path.
  if(master_delta<=(UINT32_MAX-den)/num && g_phase_remainder<den){
    const uint32_t ticks=(uint32_t)master_delta*num+g_phase_remainder;
    const uint32_t whole=ticks/den;
    delta=whole;
    g_phase_remainder=ticks-whole*den;
  }else delta=sc_audio_clock_advance(master_delta,&g_phase_remainder);
  const uint64_t target=g_cycles+delta;
  // A bounded remainder and this equality uniquely determine both results.
  // Fall back to the overflow-safe closed form for arbitrary long clocks.
  const bool valid=master<=UINT64_MAX/num && target<UINT64_MAX/den
    ? target*den+g_phase_remainder==master*num
    : target==sc_audio_clock_closed_form(master,0u) && g_phase_remainder==sc_audio_clock_remainder(master);
  if(!valid){copy_error(error,cap,"Static S-SMP AOT clock accumulator invariant failed.");return 0;}
  while(delta){
    unsigned chunk=(delta>131072u)?131072u:(unsigned)delta;
    SC_STATIC_SNES::smp.clock-=(int32)chunk;
    SC_STATIC_SNES::smp.enter();
    if(SC_STATIC_SNES::smp.sc_aot_failed_value)return fail_message(error,cap);
    if(g_sdsp_static_failed)return fail_dsp_message(error,cap);
    drain_samples();g_cycles+=chunk;delta-=chunk;
  }
  g_master=master;record_rendezvous(master,target,master_delta);copy_error(error,cap,"");return 1;
}
}
extern "C" int sc_static_apu_acquire(char *error,size_t cap){
  if(g_acquired){copy_error(error,cap,"Only one Full Static S-SMP AOT instance is supported.");return 0;}
  g_acquired=1;sc_static_apu_reset();copy_error(error,cap,"");return 1;
}
extern "C" void sc_static_apu_release(void){g_acquired=0;g_sink=nullptr;g_sink_context=nullptr;std::memset(&g_trace,0,sizeof(g_trace));}
#ifdef RNR_LIBRARY
// The verified bank loader replaces the IPL upload dialogue. Switching
// scores preserves the DSP history, running effects and fractional clock.
extern "C" int sc_static_apu_install(const uint8_t *data, unsigned address, unsigned length, int start) {
  if (!g_acquired || !data || !length || address >= 65536 || length > 65536 - address) return 0;
  auto &s = SC_STATIC_SNES::smp;
  std::memcpy(s.apuram + address, data, length);
  if (start) {
    s.regs.pc = 0x0400;
    s.status.iplrom_enable = false;
  }
  return 1;
}
#endif

extern "C" void sc_static_apu_reset(void){
#ifdef __EMSCRIPTEN__
  // A second boot reuses the global audio processor. Reset the temporary
  // operands too, so a new session starts with the same bytes as a fresh tab.
  auto &s = SC_STATIC_SNES::smp;
  s.rd = s.wr = s.dp = s.sp = s.ya = s.bit = 0;
#endif
  SC_STATIC_SNES::cpu.reset();SC_STATIC_SNES::smp.power();
  js_dsp_v10_33_power_on(&g_dsp,SC_STATIC_SNES::smp.apuram,SC_STATIC_SNES::smp.aram_known);
  g_master=g_cycles=g_pcm_frames=g_pcm_known_frames=g_pcm_unknown_frames=0;g_phase_remainder=0;
  g_max_sync_master_delta=0;g_first_sync_master_delta=0;
  g_max_followup_sync_master_delta=0;
  g_sync_calls=g_cpu_port_event_count=0;g_rendezvous_hash=g_cpu_port_event_hash=kFnvOffset;
  g_current_instruction_pc=0xffc0u;g_code_write_barriers=0;g_program_started=false;
  g_sdsp_primitive_steps=g_sdsp_brr_steps=0;g_sdsp_primitive_hash=g_sdsp_brr_hash=kFnvOffset;
  g_sdsp_static_failed=0;g_sdsp_fail_reason=0;g_sdsp_fail_phase=0;
}
extern "C" void sc_static_apu_set_sink(SCStaticAudioSink sink,void *context){g_sink=sink;g_sink_context=context;}
extern "C" void sc_static_apu_set_trace_callbacks(const SCStaticTraceCallbacks *callbacks){if(callbacks)g_trace=*callbacks;else std::memset(&g_trace,0,sizeof(g_trace));}
extern "C" void sc_static_apu_trace_instruction_event(uint16_t pc,uint8_t opcode){
  g_current_instruction_pc=pc;if(pc==0x0400u)g_program_started=true;
  if(g_trace.instruction)g_trace.instruction(g_trace.context,pc,opcode);
}
extern "C" int sc_static_apu_trace_aram_write_event(uint16_t address,uint8_t value){
  if(g_program_started&&is_code_byte(address)){++g_code_write_barriers;return 0;}
  if(g_trace.aram_write&&!g_trace.aram_write(g_trace.context,g_current_instruction_pc,address,value))return 0;
  return 1;
}
extern "C" void sc_static_apu_trace_dsp_write_event(uint8_t address,uint8_t value){if(g_trace.dsp_write)g_trace.dsp_write(g_trace.context,g_current_instruction_pc,address,value);}
extern "C" void sc_static_apu_trace_port_event(uint8_t direction,uint8_t port,uint8_t value){if(g_trace.port)g_trace.port(g_trace.context,g_current_instruction_pc,direction,port,value);}
extern "C" void sc_static_sdsp_advance(uint32_t cycles){
  if(g_sdsp_static_failed||cycles==0u)return;
  const uint8_t first=js_dsp_v10_33_phase(&g_dsp);
  const uint64_t before_brr=g_dsp.brr_groups_decoded;
  const js_stop_reason result=js_dsp_v10_33_step_smp_cycles(&g_dsp,cycles);
  g_sdsp_primitive_steps+=cycles;
  g_sdsp_primitive_hash=mix_cycles(mix8(g_sdsp_primitive_hash,first),cycles);
  const uint64_t after_brr=g_dsp.brr_groups_decoded;
  g_sdsp_brr_steps+=after_brr-before_brr;
  g_sdsp_brr_hash=mix_brr_count(g_sdsp_brr_hash,after_brr);
  if(result!=JS_STOP_NONE){g_sdsp_static_failed=1u;g_sdsp_fail_reason=(uint32_t)result;g_sdsp_fail_phase=js_dsp_v10_33_phase(&g_dsp);}
}
extern "C" uint8_t sc_static_sdsp_read(uint8_t address){
  uint8_t value=0u;const js_stop_reason result=js_dsp_v10_33_read_register(&g_dsp,address,&value);
  if(result!=JS_STOP_NONE){g_sdsp_static_failed=1u;g_sdsp_fail_reason=(uint32_t)result;g_sdsp_fail_phase=js_dsp_v10_33_phase(&g_dsp);}return value;
}
extern "C" void sc_static_sdsp_write(uint8_t address,uint8_t value){
  const js_stop_reason result=js_dsp_v10_33_write_register(&g_dsp,address,value);
  if(result!=JS_STOP_NONE){g_sdsp_static_failed=1u;g_sdsp_fail_reason=(uint32_t)result;g_sdsp_fail_phase=js_dsp_v10_33_phase(&g_dsp);}
}
extern "C" int sc_static_apu_sync_to_master(uint64_t m,char *e,size_t c){return sync_impl(m,e,c);}
extern "C" int sc_static_apu_cpu_write_port(uint64_t m,unsigned p,uint8_t v,char *e,size_t c){
  if(p>=4u){copy_error(e,c,"Invalid static APUIO port.");return 0;}if(!sync_impl(m,e,c))return 0;
  SC_STATIC_SNES::cpu.port_write((uint8)p,v);record_cpu_port(1u,m,p,v);return 1;
}
extern "C" uint8_t sc_static_apu_cpu_read_port(uint64_t m,unsigned p,int *ok,char *e,size_t c){
  if(ok) *ok=0;
  if(p>=4u){copy_error(e,c,"Invalid static APUIO port.");return 0;}
  if(!sync_impl(m,e,c)) return 0;
  const uint8_t value=(uint8_t)SC_STATIC_SNES::smp.port_read(p);
  record_cpu_port(0u,m,p,value);
  if(ok) *ok=1;
  return value;
}
extern "C" int sc_static_apu_status(SCStaticApuStatus *s){
  if(!s||!g_acquired) return 0;
  std::memset(s,0,sizeof(*s));
  s->synchronized_master_clock=g_master;s->smp_cycles=g_cycles;
  s->smp_cycle_overshoot=SC_STATIC_SNES::smp.clock;s->smp_executed_cycles=g_cycles+(uint64_t)(SC_STATIC_SNES::smp.clock<0?0:SC_STATIC_SNES::smp.clock);
  s->smp_instructions=SC_STATIC_SNES::smp.instruction_count;s->aot_validated_instructions=SC_STATIC_SNES::smp.sc_aot_instructions;
  s->pcm_frames=g_pcm_frames;s->pcm_known_frames=g_pcm_known_frames;s->pcm_unknown_frames=g_pcm_unknown_frames;s->smp_pc=SC_STATIC_SNES::smp.regs.pc;
  s->smp_a=SC_STATIC_SNES::smp.regs.B.a;s->smp_x=SC_STATIC_SNES::smp.regs.x;s->smp_y=SC_STATIC_SNES::smp.regs.B.y;s->smp_sp=SC_STATIC_SNES::smp.regs.sp;s->smp_psw=(uint8_t)(unsigned)SC_STATIC_SNES::smp.regs.p;
  s->aot_fail_pc=SC_STATIC_SNES::smp.sc_aot_fail_pc_value;
  s->expected_opcode=SC_STATIC_SNES::smp.sc_aot_expected_opcode;s->actual_opcode=SC_STATIC_SNES::smp.sc_aot_actual_opcode;
  s->aot_failed=(uint8_t)(SC_STATIC_SNES::smp.sc_aot_failed_value!=0u);s->aot_fail_reason=(uint8_t)SC_STATIC_SNES::smp.sc_aot_fail_reason_value;
  s->current_epoch=(uint8_t)(SC_STATIC_SNES::smp.status.iplrom_enable?0u:1u);s->code_write_barriers=g_code_write_barriers;
  s->sdsp_primitive_steps=g_sdsp_primitive_steps;s->sdsp_primitive_hash=g_sdsp_primitive_hash;s->sdsp_brr_steps=g_sdsp_brr_steps;s->sdsp_brr_hash=g_sdsp_brr_hash;
  s->sdsp_static_failed=g_sdsp_static_failed;s->sdsp_fail_reason=g_sdsp_fail_reason;s->sdsp_fail_phase=g_sdsp_fail_phase;
  s->dsp_phase=js_dsp_v10_33_phase(&g_dsp);s->timer_enable_mask=timer_enable_mask();
  store_timer(s->timer_target,s->timer_stage1,s->timer_stage2,s->timer_stage3,0u,SC_STATIC_SNES::smp.timer0);
  store_timer(s->timer_target,s->timer_stage1,s->timer_stage2,s->timer_stage3,1u,SC_STATIC_SNES::smp.timer1);
  store_timer(s->timer_target,s->timer_stage1,s->timer_stage2,s->timer_stage3,2u,SC_STATIC_SNES::smp.timer2);
  s->clock_ratio_numerator=SC_AUDIO_CLOCK_RATIO_NUMERATOR;s->clock_ratio_denominator=SC_AUDIO_CLOCK_RATIO_DENOMINATOR;s->clock_remainder=g_phase_remainder;
  s->maximum_sync_master_delta=g_max_sync_master_delta;s->first_sync_master_delta=g_first_sync_master_delta;s->maximum_followup_sync_master_delta=g_max_followup_sync_master_delta;s->sync_calls=g_sync_calls;s->rendezvous_hash=g_rendezvous_hash;
  s->cpu_port_event_count=g_cpu_port_event_count;s->cpu_port_event_hash=g_cpu_port_event_hash;s->initialized=1u;return 1;
}

extern "C" int sc_static_apu_read_aram(uint32_t offset,void *output,size_t bytes){
  if(!g_acquired||!output||offset>65536u||bytes>65536u-offset)return 0;
  std::memcpy(output,SC_STATIC_SNES::smp.apuram+offset,bytes);
  return 1;
}

extern "C" int sc_static_apu_read_dsp_register(uint8_t address,uint8_t *value){
  if(!g_acquired||!value||address>=128u)return 0;
  /* Every public frame boundary/APUIO rendezvous has synchronized S-DSP, so
     this diagnostic read of the live register file is side-effect free. */
  return js_dsp_v10_33_read_register(&g_dsp,address,value)==JS_STOP_NONE;
}

extern "C" size_t sc_static_apu_snapshot_size(void){return sizeof(ApuSnapshotHeader)+sizeof(SC_STATIC_SNES::SMP)+65536u+8192u+sizeof(g_dsp);}
extern "C" int sc_static_apu_snapshot_save(void *data,size_t capacity){
  ApuSnapshotHeader h{};unsigned char *out=(unsigned char*)data;
  if(!g_acquired||!data||capacity<sc_static_apu_snapshot_size())return 0;
  std::memcpy(h.magic,"RNRAPU04",8u);h.version=4u;h.smp_size=(uint32_t)sizeof(SC_STATIC_SNES::SMP);h.aram_size=65536u;h.known_size=8192u;h.dsp_size=(uint32_t)sizeof(g_dsp);
  std::memcpy(h.cpu_registers,SC_STATIC_SNES::cpu.registers,4u);
  h.master=g_master;h.cycles=g_cycles;h.pcm_frames=g_pcm_frames;h.sync_calls=g_sync_calls;h.rendezvous_hash=g_rendezvous_hash;
  h.pcm_known_frames=g_pcm_known_frames;h.pcm_unknown_frames=g_pcm_unknown_frames;
  h.cpu_port_event_count=g_cpu_port_event_count;h.cpu_port_event_hash=g_cpu_port_event_hash;h.phase_remainder=g_phase_remainder;
  h.max_sync_master_delta=g_max_sync_master_delta;h.first_sync_master_delta=g_first_sync_master_delta;h.max_followup_sync_master_delta=g_max_followup_sync_master_delta;
  h.current_instruction_pc=g_current_instruction_pc;h.code_write_barriers=g_code_write_barriers;
  h.sdsp_primitive_steps=g_sdsp_primitive_steps;h.sdsp_primitive_hash=g_sdsp_primitive_hash;h.sdsp_brr_steps=g_sdsp_brr_steps;h.sdsp_brr_hash=g_sdsp_brr_hash;
  h.sdsp_static_failed=g_sdsp_static_failed;h.sdsp_fail_reason=g_sdsp_fail_reason;h.sdsp_fail_phase=g_sdsp_fail_phase;h.program_started=g_program_started?1u:0u;
  std::memcpy(out,&h,sizeof(h));out+=sizeof(h);std::memcpy(out,&SC_STATIC_SNES::smp,sizeof(SC_STATIC_SNES::smp));out+=sizeof(SC_STATIC_SNES::smp);
  std::memcpy(out,SC_STATIC_SNES::smp.apuram,65536u);out+=65536u;std::memcpy(out,SC_STATIC_SNES::smp.aram_known,8192u);out+=8192u;std::memcpy(out,&g_dsp,sizeof(g_dsp));return 1;
}
#ifdef __EMSCRIPTEN__
/* File snapshots historically copy SMP and DSP pointers, then rebind them on
   load. Keep those process-specific values out of rollback slots and hashes.
   SMP inherits Processor, so use member addresses instead of offsetof. */
extern "C" int sc_static_apu_rollback_save(void *data, size_t capacity) {
  if (!sc_static_apu_snapshot_save(data, capacity)) return 0;
  const auto &s = SC_STATIC_SNES::smp;
  auto image = static_cast<unsigned char *>(data) + sizeof(ApuSnapshotHeader);
  auto clear = [image](auto &member) {
    auto offset = reinterpret_cast<const unsigned char *>(&member)
                - reinterpret_cast<const unsigned char *>(&s);
    std::memset(image + offset, 0, sizeof(member));
  };
  clear(s.apuram);
  clear(s.aram_known);
  auto dsp = image + sizeof(s) + 65536u + 8192u;
  std::memset(dsp + offsetof(js_dsp_v10_33, aram), 0, sizeof(g_dsp.aram));
  std::memset(dsp + offsetof(js_dsp_v10_33, aram_known), 0, sizeof(g_dsp.aram_known));
  return 1;
}
extern "C" int sc_static_apu_rollback_load(const void *data, size_t size, uint64_t master) {
  if (!data || size != sc_static_apu_snapshot_size()) return 0;
  ApuSnapshotHeader h;
  std::memcpy(&h, data, sizeof(h));
  if (h.master != master || h.cycles != sc_audio_clock_closed_form(master, 0u) ||
      h.phase_remainder != sc_audio_clock_remainder(master) || h.sdsp_static_failed) return 0;
  const auto &s = SC_STATIC_SNES::smp;
  const auto image = static_cast<const unsigned char *>(data) + sizeof(h);
  auto nullField = [image](auto &member) {
    auto offset = reinterpret_cast<const unsigned char *>(&member)
                - reinterpret_cast<const unsigned char *>(&s);
    uintptr_t p;
    std::memcpy(&p, image + offset, sizeof(p));
    return p == 0;
  };
  if (!nullField(s.apuram) || !nullField(s.aram_known)) return 0;
  js_dsp_v10_33 d;
  std::memcpy(&d, image + sizeof(s) + 65536u + 8192u, sizeof(d));
  if (d.aram || d.aram_known || d.phase >= JS_V10_33_DSP_PHASES ||
      d.echo_history_pos >= 8 || d.pcm_count ||
      d.pcm_read_index >= JS_V10_33_PCM_FIFO_FRAMES || d.pcm_read_index != d.pcm_write_index)
    return 0;
  for (const auto &v : d.voices) {
    if (v.buffer_pos > 8 || v.buffer_pos % 4 || v.interpolation_position > 0x7fffu ||
        v.envelope_mode > JS_DSP_ENV_V10_33_SUSTAIN) return 0;
  }
  // The file reader rebinds both processors' audio memory to this instance.
  return sc_static_apu_snapshot_load(data, size, nullptr, 0);
}
#endif
extern "C" int sc_static_apu_snapshot_load(const void *data,size_t size,char *error,size_t error_capacity){
  ApuSnapshotHeader h;const unsigned char *in=(const unsigned char*)data;uint8 *apuram,*known;
  if(!g_acquired||!data||size!=sc_static_apu_snapshot_size()){copy_error(error,error_capacity,"Static audio snapshot size is invalid.");return 0;}
  std::memcpy(&h,in,sizeof(h));in+=sizeof(h);
  if(std::memcmp(h.magic,"RNRAPU04",8u)!=0||h.version!=4u||h.smp_size!=sizeof(SC_STATIC_SNES::SMP)||h.aram_size!=65536u||h.known_size!=8192u||h.dsp_size!=sizeof(g_dsp)){copy_error(error,error_capacity,"Static audio snapshot is from another build.");return 0;}
  apuram=SC_STATIC_SNES::smp.apuram;known=SC_STATIC_SNES::smp.aram_known;std::memcpy(&SC_STATIC_SNES::smp,in,sizeof(SC_STATIC_SNES::smp));SC_STATIC_SNES::smp.apuram=apuram;SC_STATIC_SNES::smp.aram_known=known;in+=sizeof(SC_STATIC_SNES::smp);
  std::memcpy(apuram,in,65536u);in+=65536u;std::memcpy(known,in,8192u);in+=8192u;std::memcpy(&g_dsp,in,sizeof(g_dsp));g_dsp.aram=apuram;g_dsp.aram_known=known;std::memcpy(SC_STATIC_SNES::cpu.registers,h.cpu_registers,4u);
  g_master=h.master;g_cycles=h.cycles;g_pcm_frames=h.pcm_frames;g_sync_calls=h.sync_calls;g_rendezvous_hash=h.rendezvous_hash;
  g_pcm_known_frames=h.pcm_known_frames;g_pcm_unknown_frames=h.pcm_unknown_frames;
  g_cpu_port_event_count=h.cpu_port_event_count;g_cpu_port_event_hash=h.cpu_port_event_hash;g_phase_remainder=h.phase_remainder;
  g_max_sync_master_delta=h.max_sync_master_delta;g_first_sync_master_delta=h.first_sync_master_delta;g_max_followup_sync_master_delta=h.max_followup_sync_master_delta;
  g_current_instruction_pc=(uint16_t)h.current_instruction_pc;g_code_write_barriers=h.code_write_barriers;
  g_sdsp_primitive_steps=h.sdsp_primitive_steps;g_sdsp_primitive_hash=h.sdsp_primitive_hash;g_sdsp_brr_steps=h.sdsp_brr_steps;g_sdsp_brr_hash=h.sdsp_brr_hash;
  g_sdsp_static_failed=h.sdsp_static_failed;g_sdsp_fail_reason=h.sdsp_fail_reason;g_sdsp_fail_phase=h.sdsp_fail_phase;g_program_started=h.program_started!=0u;
  copy_error(error,error_capacity,"");return 1;
}
