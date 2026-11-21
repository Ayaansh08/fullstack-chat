import sys
import os
import importlib.machinery

# Transparently import stdlib platform so any stdlib or 3rd-party dependency (e.g. twisted, cryptography, channels)
# that calls platform.system(), platform.python_implementation(), etc. continues to work 100% seamlessly.
_stdlib_dir = os.path.dirname(os.__file__)
_stdlib_platform_path = os.path.join(_stdlib_dir, 'platform.py')
if os.path.isfile(_stdlib_platform_path):
    _loader = importlib.machinery.SourceFileLoader('_stdlib_platform', _stdlib_platform_path)
    _stdlib_mod = _loader.load_module()
    for _attr in dir(_stdlib_mod):
        if not _attr.startswith('__'):
            globals()[_attr] = getattr(_stdlib_mod, _attr)

default_app_config = 'platform.apps.PlatformConfig'
