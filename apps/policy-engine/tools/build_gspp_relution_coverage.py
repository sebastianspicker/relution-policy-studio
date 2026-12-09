#!/usr/bin/env python3
"""Build the Grundschutz++ to Relution coverage artifact from tracked inputs."""

import sys

from _harvest_bsi_grundschutz_modules.bsi_plusplus_relution_coverage import main

sys.dont_write_bytecode = True

if __name__ == "__main__":
    main()
