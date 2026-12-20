"""Compatibility entrypoint for deployments importing ``handler.lambda_handler``."""

if __package__:
    from .lambda_function import lambda_handler
else:
    from lambda_function import lambda_handler

__all__ = ["lambda_handler"]