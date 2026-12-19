"""Compatibility entrypoint for deployments importing ``handler.lambda_handler``."""

from lambda_function import lambda_handler

__all__ = ["lambda_handler"]