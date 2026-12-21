// Transpiled from OpenAI DevKit TypeScript for Resumetric. See ../LICENSE.
import OpenAI from "openai";
import { apiError, ChatGPTError, isObject } from "./errors.js";
export async function streamResponse(accessToken, options, signal) {
    const input = typeof options.input === "string" ? [
        {
            role: "user",
            content: options.input
        }
    ] : options.input;
    if (!Array.isArray(input) || input.some((message)=>!isObject(message) || ![
            "user",
            "assistant",
            "developer"
        ].includes(String(message.role)) || typeof message.content !== "string")) {
        throw new ChatGPTError("invalid_request", "Use text messages with user, assistant, or developer roles. Put system guidance in instructions.");
    }
    const client = new OpenAI({
        apiKey: accessToken,
        baseURL: "https://api.openai.com/v1",
        organization: null,
        project: null,
        logLevel: "warn",
        maxRetries: 0,
        fetchOptions: {
            redirect: "error"
        },
        defaultHeaders: {
            authorization: `Bearer ${accessToken}`,
            "openai-organization": null,
            "openai-project": null
        }
    });
    const requestSignal = AbortSignal.any([
        signal,
        AbortSignal.timeout(180_000)
    ]);
    let response;
    try {
        const result = await client.responses.create({
            model: options.model,
            input: input.map((message)=>({
                    role: message.role,
                    content: message.content
                })),
            ...options.instructions !== undefined ? {
                instructions: options.instructions
            } : {},
            store: false,
            stream: true
        }, {
            signal: requestSignal,
            headers: {
                accept: "text/event-stream"
            }
        }).withResponse();
        response = result.response;
        const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
        if (!response.body || contentType && contentType !== "text/event-stream") {
            await response.body?.cancel();
            throw new ChatGPTError("invalid_stream", "ChatGPT did not return the expected response stream.", true, response.status);
        }
        let completed = false;
        let text = "";
        for await (const event of result.data){
            requestSignal.throwIfAborted();
            if (!isObject(event)) continue;
            if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
                text += event.delta;
                if (text.length > 16 * 1024 * 1024) throw new ChatGPTError("response_too_large", "The response was too large. Try a smaller request.");
                options.onDelta?.(event.delta);
            } else if (event.type === "response.failed" || event.type === "error") {
                const detail = event.type === "response.failed" ? event.response : event;
                throw apiError(detail, response.status, result.request_id);
            } else if (event.type === "response.incomplete") {
                throw new ChatGPTError("response_incomplete", "ChatGPT stopped before completing the response. You can keep the partial text or try again.", true);
            } else if (event.type === "response.completed") {
                completed = true;
                break;
            }
        }
        requestSignal.throwIfAborted();
        if (!completed) throw new ChatGPTError("stream_interrupted", "The response ended before completion. You can keep the partial text or try again.", true);
        return {
            text
        };
    } catch (error) {
        if (signal.aborted) throw new ChatGPTError("cancelled", "The response was cancelled.");
        if (error instanceof ChatGPTError) throw error;
        if (error instanceof OpenAI.APIError && !(error instanceof OpenAI.APIConnectionError) && !(error instanceof OpenAI.APIUserAbortError)) {
            const detail = typeof error.error === "string" ? {
                error: error.error
            } : error.error;
            throw apiError(detail, error.status ?? response?.status, error.requestID ?? response?.headers.get("x-request-id"));
        }
        if (!response) throw new ChatGPTError("network_error", "Could not reach ChatGPT. Check your connection and try again.", true);
        if (error instanceof SyntaxError) throw new ChatGPTError("invalid_stream", "The response stream contained an invalid event. Try again.", true);
        throw new ChatGPTError("stream_interrupted", "The connection was interrupted. You can keep the partial text or try again.", true);
    }
}
