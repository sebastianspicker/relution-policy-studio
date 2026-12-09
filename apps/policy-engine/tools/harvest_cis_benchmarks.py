#!/usr/bin/env python3
"""Launch the offline CIS benchmark harvest pipeline."""

import sys

from _harvest_cis_benchmarks_modules.cis_parser_core import main

sys.dont_write_bytecode = True

if __name__ == "__main__":
    # main() owns the argument parser; a second one here rejected --defer-artifacts.
    main()
