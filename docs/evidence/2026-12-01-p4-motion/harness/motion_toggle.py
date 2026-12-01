"""Read/toggle Windows client-area animation flag; Chromium maps it to prefers-reduced-motion."""
import ctypes
import sys

user32 = ctypes.windll.user32
SPI_GETCLIENTAREAANIMATION = 0x1042
SPI_SETCLIENTAREAANIMATION = 0x1043
SPIF_UPDATEINIFILE = 0x01
SPIF_SENDCHANGE = 0x02


def get():
    flag = ctypes.c_bool(False)
    ok = user32.SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, ctypes.byref(flag), 0)
    if not ok:
        raise OSError('SystemParametersInfo GET failed')
    return flag.value


def set_value(value):
    # SET 动作的 pvParam 是 BOOL 值本身（指针形式会被当作 TRUE）。
    ok = user32.SystemParametersInfoW(
        SPI_SETCLIENTAREAANIMATION, 0, ctypes.c_void_p(1 if value else 0),
        SPIF_UPDATEINIFILE | SPIF_SENDCHANGE
    )
    if not ok:
        raise OSError('SystemParametersInfo SET failed')


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'get':
        print('true' if get() else 'false')
    elif cmd == 'on':
        set_value(True)
        print('animations on')
    elif cmd == 'off':
        set_value(False)
        print('animations off')
    else:
        raise SystemExit('usage: motion_toggle.py get|on|off')
