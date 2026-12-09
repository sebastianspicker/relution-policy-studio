#!/usr/bin/env python3
"""Build the policy wizard question catalogue from tracked inputs and curated overrides."""

import sys

from _question_catalog_modules.cli import main

sys.dont_write_bytecode = True

if __name__ == "__main__":
    sys.exit(main())
