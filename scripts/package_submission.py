"""Compatibility entry point for the NLP WhyLab project packager."""
if __package__:
    from .package_project import main
else:
    from package_project import main


if __name__ == "__main__":
    main()
