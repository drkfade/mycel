#ifndef MYCEL_NATIVE_RUNTIME_STD_H
#define MYCEL_NATIVE_RUNTIME_STD_H

#include "runtime.h"

// std.math
double mx_std_sin(double x);
double mx_std_cos(double x);
double mx_std_tan(double x);
double mx_std_asin(double x);
double mx_std_acos(double x);
double mx_std_atan(double x);
double mx_std_atan2(double y, double x);
double mx_std_exp(double x);
double mx_std_log(double x);
double mx_std_log2(double x);
double mx_std_log10(double x);
double mx_std_sqrt(double x);
double mx_std_pow(double x, double y);
double mx_std_random(void);
int64_t mx_std_randomInt(int64_t lo, int64_t hi);

// std.env
MxVal mx_std_env_args(void);
MxVal mx_std_env_get(MxVal name);
MxVal mx_std_env_platform(void);

// std.fs
MxVal mx_std_fs_readText(MxVal path);
MxVal mx_std_fs_writeText(MxVal path, MxVal text);
MxVal mx_std_fs_appendText(MxVal path, MxVal text);
MxVal mx_std_fs_exists(MxVal path);
MxVal mx_std_fs_isDir(MxVal path);
MxVal mx_std_fs_list(MxVal path);
MxVal mx_std_fs_mkdirs(MxVal path);
MxVal mx_std_fs_remove(MxVal path);
MxVal mx_std_fs_size(MxVal path);
MxVal mx_std_fs_join(MxVal a, MxVal b);
MxVal mx_std_fs_dirname(MxVal path);
MxVal mx_std_fs_basename(MxVal path);

// std.json (json_tid is the TypeDecl id of std.json.Json)
MxVal mx_std_json_parse(MxVal text, uint32_t json_tid);
MxVal mx_std_json_stringify(MxVal j);
MxVal mx_std_json_pretty(MxVal j);
MxVal mx_std_json_encode(MxVal v);

// std.time
int64_t mx_std_time_nowMs(void);
double mx_std_time_monotonicMs(void);
MxVal mx_std_time_iso(int64_t ms);

// prelude extras
MxVal mx_std_repr(MxVal v);
MxVal mx_std_typeName(MxVal v);
double mx_std_round(double v, int64_t digits);

#endif
