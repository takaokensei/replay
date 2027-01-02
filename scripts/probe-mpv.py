"""Headless libmpv decoder smoke test. Use only local synthetic fixtures longer than 110s."""
import ctypes as c
import json
import pathlib
import sys
import time

lib = c.CDLL("libmpv.so.2")
P, S = c.c_void_p, c.c_char_p


def bind(name, result, *args):
    fn = getattr(lib, "mpv_" + name)
    fn.argtypes, fn.restype = args, result
    return fn


create = bind("create", P)
destroy = bind("terminate_destroy", None, P)
option = bind("set_option_string", c.c_int, P, S, S)
init = bind("initialize", c.c_int, P)
command = bind("command", c.c_int, P, c.POINTER(S))
prop = bind("get_property_string", P, P, S)
free = bind("free", None, P)


def read(ctx, name):
    ptr = prop(ctx, name.encode())
    if ptr:
        try:
            return c.string_at(ptr).decode()
        finally:
            free(ptr)


def check(code):
    if code < 0:
        raise RuntimeError(code)


def probe(path):
    ctx = create()
    if not ctx:
        raise RuntimeError("create")
    try:
        for key, val in dict(config="no", vo="null", ao="null", hwdec="no", pause="yes").items():
            check(option(ctx, key.encode(), val.encode()))
        check(init(ctx))
        times = []
        for pos in [0, 108, 4, 108]:
            args = [b"seek", str(pos).encode(), b"absolute+exact"] if pos else [b"loadfile", bytes(path)]
            start = time.monotonic()
            check(command(ctx, (S * (len(args)+1))(*args, None)))
            while time.monotonic() - start < 8:
                t = read(ctx, "time-pos")
                if t and abs(float(t)-pos) < .2 and read(ctx, "video-params/w") and read(ctx, "seeking") == "no":
                    break
                time.sleep(.005)
            else:
                raise TimeoutError(pos)
            times.append(round(1000*(time.monotonic()-start)))
        print(json.dumps(dict(container=path.suffix, codec=read(ctx, "video-codec"),
                              tracks=read(ctx, "track-list/count"), ready_ms=times)))
    finally:
        destroy(ctx)


for arg in sys.argv[1:]:
    probe(pathlib.Path(arg).resolve(strict=True))
