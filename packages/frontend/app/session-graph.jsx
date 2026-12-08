"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BaseEdge,
  Controls,
  getSmoothStepPath,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { requestChat } from "../lib/chat-client";
import { requestBrainstorm } from "../lib/expand-client";
import { highlightSelection } from "../lib/graph-highlight";
import {
  hasDescription,
  layoutGraph,
  nodeHeight,
  nodeLabel,
  roundedPath,
  routePoints
} from "../lib/graph-layout";
import { MAX_SELECTED } from "../lib/node-selection";
import { FLAGS, nextFlagStatus } from "../lib/node-status";
import { ChatPanel } from "./chat-panel";
import { SessionComposer } from "./session-composer";
import { useNodeSelection } from "./use-node-selection";
import {
  addManualChildAction,
  editNodeAction,
  pruneNodeAction,
  setNodeStatusAction
} from "./sessions/[id]/node-actions";

//node positions are computed by layoutGraph on every load, and
//the stored position columns are not used (#70)
function toCanvasGraph(graph) {
  const { nodes, edges } = layoutGraph(graph);
  return {
    nodes: nodes.map((node) => ({ ...node, type: "session" })),
    edges: edges.map((edge) => ({
      ...edge,
      type: "routed",
      animated: false
    }))
  };
}

// Draws an edge along the route layoutGraph gave it, so an edge
// that skips a level runs between the cards of the skipped column
// instead of behind them, and each parent has its own line into a
// shared child (#110). The ends follow the card handles. An edge
// with no route is drawn as a step edge, as before.
function RoutedEdge({
  id,
  data,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  style
}) {
  const path = data?.route
    ? roundedPath(
        routePoints(
          data.route,
          sourceX,
          sourceY,
          targetX,
          targetY
        )
      )
    : getSmoothStepPath({
        sourceX,
        sourceY,
        targetX,
        targetY,
        sourcePosition,
        targetPosition
      })[0];
  return (
    <BaseEdge
      id={id}
      path={path}
      markerEnd={markerEnd}
      style={style}
    />
  );
}

const edgeTypes = { routed: RoutedEdge };

// One selected idea gets a blue ring. With two or more selected,
// each gets a purple ring and a numbered badge on its top-left
// corner, so a multi-node selection reads differently from a
// single one (#94, #110).
function selectionClass(data, selected) {
  if (!selected) return "";
  return data.selectionSize > 1
    ? " is-multi-selected"
    : " is-selected";
}

// The card shows the idea's title as its main text (#90). A liked
// or disliked idea gets a tinted card, a coloured left edge and a
// labelled flag on its top edge; a pending idea shows none (#91,
// #110). The flag sits over the border, so it does not change the
// card's height and the layout estimate still holds. While the
// model works from an idea, its card pulses and a label on its
// bottom edge says what is running.
function SessionNode({ data, selected }) {
  const flag = FLAGS[data.status];
  const statusClass = flag
    ? ` session-node--${data.status}`
    : "";
  const isMulti = selected && data.selectionSize > 1;
  const pendingClass = data.pendingLabel ? " is-pending" : "";
  return (
    <div
      className={`session-node${statusClass}${selectionClass(data, selected)}${pendingClass}`}>
      <Handle type="target" position={Position.Left} />
      {isMulti && (
        <span
          className="session-node__order"
          role="img"
          aria-label={`Selected ${data.selectionOrder} of ${data.selectionSize}`}>
          <span aria-hidden="true">{data.selectionOrder}</span>
        </span>
      )}
      {flag && (
        <span
          className={`session-node__flag session-node__flag--${data.status}`}
          role="img"
          aria-label={flag}
          title={flag}>
          <span aria-hidden="true">⚑ {flag}</span>
        </span>
      )}
      <span className="session-node__label">
        {nodeLabel(data)}
      </span>
      {/* the arrow opens the full description under the title.
          selectNode sees a click on it and does not change the
          selection. */}
      {hasDescription(data) && data.expanded && (
        <span className="session-node__description">
          {data.content}
        </span>
      )}
      {hasDescription(data) && (
        <button
          type="button"
          className="session-node__toggle nodrag nopan"
          aria-expanded={Boolean(data.expanded)}
          aria-label={
            data.expanded
              ? "Hide description"
              : "Show description"
          }
          title={
            data.expanded
              ? "Hide description"
              : "Show description"
          }>
          <span aria-hidden="true">
            {data.expanded ? "▴" : "▾"}
          </span>
        </button>
      )}
      {data.pendingLabel && (
        <span className="session-node__pending">
          {data.pendingLabel}
        </span>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { session: SessionNode };

// A fit never zooms out so far that card text drops below about
// 10px, or zooms a small graph in past life size. A graph too big
// for that is centred, and the rest is a pan away (#110).
const FIT_VIEW_OPTIONS = {
  padding: 0.1,
  minZoom: 0.7,
  maxZoom: 1.1
};

// children go at the bottom of the side panel, under the
// selection tools, so the page can add its own panels there
export function SessionGraph({ graph, sessionId, children }) {
  const canvasGraph = useMemo(
    () => toCanvasGraph(graph),
    [graph]
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(
    canvasGraph.nodes
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState(
    canvasGraph.edges
  );
  const flowRef = useRef(null);
  const [fitRequest, setFitRequest] = useState(null);
  const [isExpanding, setIsExpanding] = useState(false);
  const [isChatting, setIsChatting] = useState(false);
  // the ideas the model is working from, and what it is doing,
  // so their cards can show it while the request runs (#110)
  const [pendingWork, setPendingWork] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [composerMode, setComposerMode] = useState("chat");
  const [chatTurns, setChatTurns] = useState([]);
  const [chatError, setChatError] = useState(null);
  const [nodeText, setNodeText] = useState("");
  const [childText, setChildText] = useState("");
  const [error, setError] = useState(null);
  const { selectedIds, clickNode, clear } = useNodeSelection(
    resetForms,
    confirmSelectionChange
  );
  const selectedNodes = selectedIds
    .map((id) => nodes.find((node) => node.id === id))
    .filter(Boolean);
  // the single-node actions need exactly one selected node
  const selectedNode =
    selectedNodes.length === 1 ? selectedNodes[0] : null;
  const isBusy = isExpanding || isChatting || isSaving;
  // The starting idea has no parent. Deleting it would delete
  // every idea and leave nothing to select, so Delete branch is
  // off for it. Deleting the session removes it instead.
  // A session that holds only its starting idea gets a hint on
  // the canvas that says how to grow the first branches (#110)
  const onlyRoot = nodes.length === 1 ? nodes[0] : null;
  const isRootSelected =
    selectedNode !== null &&
    !edges.some((edge) => edge.target === selectedNode.id);

  // the selection's ancestors and children stay clear, and the
  // other ideas and edges fade
  const highlight = useMemo(
    () => highlightSelection(edges, selectedIds),
    [edges, selectedIds]
  );

  // React Flow draws a node as selected from its `selected`
  // field, so the field follows the selection hook
  const canvasNodes = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        selected: selectedIds.includes(node.id),
        // the card numbers itself in a multi-node selection
        data: {
          ...node.data,
          selectionOrder: selectedIds.indexOf(node.id) + 1,
          selectionSize: selectedIds.length,
          pendingLabel: pendingWork?.ids.includes(node.id)
            ? pendingWork.label
            : null
        },
        className:
          highlight && !highlight.nodeIds.has(node.id)
            ? "is-faded"
            : undefined
      })),
    [nodes, selectedIds, highlight, pendingWork]
  );

  // Highlighted edges come last, so React Flow draws them above
  // the faded edges. A zIndex would also lift them above the
  // nodes and draw a line across an idea's text.
  const canvasEdges = useMemo(() => {
    if (!highlight) return edges;
    const faded = [];
    const highlighted = [];
    for (const edge of edges) {
      if (highlight.edgeIds.has(edge.id)) {
        highlighted.push({
          ...edge,
          className: "is-highlighted"
        });
      } else {
        faded.push({ ...edge, className: "is-faded" });
      }
    }
    return [...faded, ...highlighted];
  }, [edges, highlight]);

  function resetForms(ids) {
    const single =
      ids.length === 1
        ? nodes.find((node) => node.id === ids[0])
        : null;
    setNodeText(single?.data.content ?? "");
    setChildText("");
    setError(null);
  }

  function confirmSelectionChange() {
    if (chatTurns.length === 0) return true;
    if (
      !window.confirm(
        "Changing the selected ideas will end this chat. Continue?"
      )
    ) {
      return false;
    }
    endChat();
    return true;
  }

  function endChat() {
    setChatTurns([]);
    setChatError(null);
  }

  function selectNode(event, node) {
    // the arrow on a card opens its description and leaves the
    // selection as it is
    if (event.target.closest?.(".session-node__toggle")) {
      toggleDescription(node.id);
      return;
    }
    clickNode(
      node.id,
      event.shiftKey || event.metaKey || event.ctrlKey
    );
  }

  // New ideas can land outside the view, so the view fits them
  // and the ideas they came from after they are added (#124,
  // #110). Fitting the whole graph would shrink a large one until
  // its text is unreadable. The fit runs
  // after React commits the new nodes: called earlier, React Flow
  // can fit the old graph. React Flow then waits until it has
  // measured the new nodes. A like, an edit or a selection change
  // does not move the view.
  useEffect(() => {
    if (fitRequest === null) return;
    flowRef.current?.fitView({
      ...FIT_VIEW_OPTIONS,
      nodes: fitRequest.ids.map((id) => ({ id })),
      duration: 300
    });
  }, [fitRequest]);

  // a new object each time, so the same ids still trigger a fit
  function fitNewIdeas(addedNodes, parentIds) {
    setFitRequest({
      ids: [...parentIds, ...addedNodes.map((node) => node.id)]
    });
  }

  // Creates new ideas from the one to four selected nodes. With
  // more than one, every new idea has all of them as parents
  // (#73, #114). The composer (#72) passes the typed text as the
  // instruction.
  async function brainstorm(instruction = "") {
    if (selectedNodes.length === 0 || isBusy) return;

    setIsExpanding(true);
    setPendingWork({
      ids: selectedNodes.map((node) => node.id),
      label: "Brainstorming…"
    });
    setError(null);
    try {
      const expansion = await requestBrainstorm(
        sessionId,
        selectedNodes.map((node) => node.id),
        instruction
      );
      const nextGraph = toCanvasGraph({
        nodes: [...nodes, ...expansion.nodes],
        edges: [...edges, ...expansion.edges]
      });
      setNodes(nextGraph.nodes);
      setEdges(nextGraph.edges);
      fitNewIdeas(
        expansion.nodes,
        selectedNodes.map((node) => node.id)
      );
    } catch (err) {
      setError(err.message ?? "The expansion failed.");
    } finally {
      setIsExpanding(false);
      setPendingWork(null);
    }
  }

  async function chat(message) {
    if (
      selectedNodes.length === 0 ||
      isBusy ||
      message.trim() === ""
    ) {
      return;
    }

    const userTurn = { role: "user", content: message.trim() };
    setIsChatting(true);
    setPendingWork({
      ids: selectedNodes.map((node) => node.id),
      label: "Thinking…"
    });
    setChatError(null);
    setChatTurns((currentTurns) => [...currentTurns, userTurn]);
    try {
      const reply = await requestChat(
        sessionId,
        selectedNodes.map((node) => node.id),
        chatTurns,
        userTurn.content
      );
      setChatTurns((currentTurns) => [
        ...currentTurns,
        { role: "assistant", content: reply }
      ]);
    } catch (err) {
      setChatError(err.message ?? "The chat reply failed.");
    } finally {
      setIsChatting(false);
      setPendingWork(null);
    }
  }

  function sendComposer(message) {
    if (composerMode === "chat") return chat(message);
    return brainstorm(message);
  }

  function changeComposerMode(mode) {
    if (mode === composerMode) return;
    if (chatTurns.length > 0) {
      if (
        !window.confirm(
          "Changing the mode will end this chat. Continue?"
        )
      ) {
        return;
      }
      setChatTurns([]);
      setChatError(null);
    }
    setComposerMode(mode);
  }

  // The saved node carries the stored position, which is empty
  // because layoutGraph places every node (#70). Only its data is
  // taken, so the node keeps its place on the canvas.
  function replaceNode(updatedNode) {
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === updatedNode.id
          ? { ...node, data: withOpenState(node, updatedNode) }
          : node
      )
    );
  }

  // The saved node comes from the server, which does not know
  // whether its card is open. The card stays as it was.
  function withOpenState(node, updatedNode) {
    return {
      ...updatedNode.data,
      expanded: node.data.expanded
    };
  }

  // Opens or closes a card's description. The card's height
  // changes, so the layout runs again and the other cards move
  // instead of being covered.
  function toggleDescription(nodeId) {
    const nextGraph = toCanvasGraph({
      nodes: nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                expanded: !node.data.expanded
              }
            }
          : node
      ),
      edges
    });
    setNodes(nextGraph.nodes);
    setEdges(nextGraph.edges);
  }

  // An edit can change a card's height, for example when the
  // title gives way to a long description (#121). The layout
  // then runs again, so the cards below move instead of
  // overlapping it. Otherwise the node keeps its place, as for a
  // like (#119).
  function saveEditedNode(updatedNode) {
    const current = nodes.find(
      (node) => node.id === updatedNode.id
    );
    if (
      !current ||
      nodeHeight(current.data) ===
        nodeHeight(withOpenState(current, updatedNode))
    ) {
      replaceNode(updatedNode);
      return;
    }

    const nextGraph = toCanvasGraph({
      nodes: nodes.map((node) =>
        node.id === updatedNode.id
          ? { ...node, data: withOpenState(node, updatedNode) }
          : node
      ),
      edges
    });
    setNodes(nextGraph.nodes);
    setEdges(nextGraph.edges);
  }

  async function saveStatus(status) {
    if (!selectedNode || isBusy) return;

    setIsSaving(true);
    setError(null);
    try {
      const node = await setNodeStatusAction(
        sessionId,
        selectedNode.id,
        status
      );
      if (!node)
        throw new Error("The status could not be saved.");
      replaceNode(node);
    } catch (err) {
      setError(err.message ?? "The status could not be saved.");
    } finally {
      setIsSaving(false);
    }
  }

  async function editSelectedNode(event) {
    event.preventDefault();
    if (!selectedNode || isBusy) return;

    setIsSaving(true);
    setError(null);
    try {
      const node = await editNodeAction(
        sessionId,
        selectedNode.id,
        nodeText
      );
      if (!node)
        throw new Error("The node text could not be saved.");
      saveEditedNode(node);
      setNodeText(node.data.content);
      endChat();
    } catch (err) {
      setError(
        err.message ?? "The node text could not be saved."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function addManualChild(event) {
    event.preventDefault();
    if (!selectedNode || isBusy) return;

    setIsSaving(true);
    setError(null);
    try {
      const addition = await addManualChildAction(
        sessionId,
        selectedNode.id,
        childText
      );
      if (!addition)
        throw new Error("The child could not be added.");
      const nextGraph = toCanvasGraph({
        nodes: [...nodes, ...addition.nodes],
        edges: [...edges, ...addition.edges]
      });
      setNodes(nextGraph.nodes);
      setEdges(nextGraph.edges);
      fitNewIdeas(addition.nodes, [selectedNode.id]);
      setChildText("");
    } catch (err) {
      setError(err.message ?? "The child could not be added.");
    } finally {
      setIsSaving(false);
    }
  }

  async function pruneSelectedNode() {
    if (!selectedNode || isBusy) return;
    if (
      !window.confirm("Delete this idea and its descendants?")
    ) {
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const deletedIds = await pruneNodeAction(
        sessionId,
        selectedNode.id
      );
      if (!deletedIds)
        throw new Error("The branch could not be deleted.");
      const deleted = new Set(deletedIds);
      setNodes((currentNodes) =>
        currentNodes.filter((node) => !deleted.has(node.id))
      );
      setEdges((currentEdges) =>
        currentEdges.filter(
          (edge) =>
            !deleted.has(edge.source) &&
            !deleted.has(edge.target)
        )
      );
      endChat();
      clear(true);
    } catch (err) {
      setError(
        err.message ?? "The branch could not be deleted."
      );
    } finally {
      setIsSaving(false);
    }
  }

  // The canvas fills the space on the left and the tools sit in a
  // panel on the right, so nothing is pushed below the fold (#110)
  return (
    <section
      aria-label="Session graph"
      className="session-workspace">
      <div
        className="session-graph"
        aria-busy={pendingWork !== null}>
        {onlyRoot && !pendingWork && !error && (
          <div className="session-graph__empty">
            <p>
              <strong>Only the starting idea so far.</strong>{" "}
              {selectedIds.length > 0
                ? "Choose Brainstorm and press Expand to grow its first branches."
                : "Select it, then choose Brainstorm and press Expand to grow its first branches."}
            </p>
            {selectedIds.length === 0 && (
              <button
                type="button"
                className="button--primary button--sm"
                onClick={() => clickNode(onlyRoot.id, false)}>
                Select the starting idea
              </button>
            )}
          </div>
        )}
        {/* the selection hook owns selection, so React Flow's
            own click, Shift-drag box and Backspace removal are
            off */}
        <ReactFlow
          nodes={canvasNodes}
          edges={canvasEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={selectNode}
          onPaneClick={clear}
          elementsSelectable={false}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          deleteKeyCode={null}
          onInit={(flow) => {
            flowRef.current = flow;
          }}
          colorMode="dark"
          fitView
          fitViewOptions={FIT_VIEW_OPTIONS}
          minZoom={0.3}
          maxZoom={1.75}>
          <Background gap={18} size={1} />
          <Controls />
          <MiniMap zoomable pannable />
        </ReactFlow>
        {/* An error floats over the top of the canvas, so
            the panel and the canvas do not move when it appears
            or goes (#110) */}
        {error && (
          <div className="session-graph__toast">
            <p role="alert">{error}</p>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}
      </div>
      <div className="session-panel">
        <div
          className="session-graph__selection"
          aria-live="polite">
          {/* each selected idea has its own line, so a long idea
            does not push the other one out of view */}
          <div
            className={`session-graph__selected${selectedNodes.length > 1 ? " session-graph__selected--multi" : ""}`}>
            {selectedNodes.length > 0 ? (
              <>
                <p>
                  {selectedNodes.length > 1
                    ? "Selected ideas:"
                    : "Selected idea:"}
                </p>
                <ul>
                  {selectedNodes.map((node) => (
                    <li key={node.id} title={node.data.content}>
                      <strong>{node.data.content}</strong>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>
                Select an idea to expand it. Shift-click up to{" "}
                {MAX_SELECTED - 1} more ideas to combine them.
              </p>
            )}
          </div>
          <SessionComposer
            mode={composerMode}
            onModeChange={changeComposerMode}
            onSubmit={sendComposer}
            isPending={isExpanding || isChatting}
            disabled={selectedNodes.length === 0 || isSaving}
          />
          {composerMode === "chat" && (
            <ChatPanel
              turns={chatTurns}
              isPending={isChatting}
              error={chatError}
              hasSelection={selectedNodes.length > 0}
            />
          )}
          <fieldset className="session-graph__markers">
            <legend>Markers</legend>
            {Object.entries(FLAGS).map(([status, flag]) => (
              <button
                key={status}
                type="button"
                className={`flag-toggle flag-toggle--${status}`}
                aria-label={`Flag as ${flag.toLowerCase()}`}
                aria-pressed={
                  selectedNode?.data.status === status
                }
                title={flag}
                onClick={() =>
                  saveStatus(
                    nextFlagStatus(
                      selectedNode.data.status,
                      status
                    )
                  )
                }
                disabled={!selectedNode || isBusy}>
                <span
                  className="flag-toggle__dot"
                  aria-hidden="true"
                />
              </button>
            ))}
          </fieldset>
          <form onSubmit={editSelectedNode}>
            <label>
              Edit idea
              <input
                value={nodeText}
                onChange={(event) =>
                  setNodeText(event.target.value)
                }
                disabled={!selectedNode || isBusy}
                maxLength={500}
                required
              />
            </label>
            <button
              type="submit"
              disabled={!selectedNode || isBusy}>
              Save text
            </button>
          </form>
          <form onSubmit={addManualChild}>
            <label>
              Add child
              <input
                value={childText}
                onChange={(event) =>
                  setChildText(event.target.value)
                }
                disabled={!selectedNode || isBusy}
                maxLength={500}
                required
              />
            </label>
            <button
              type="submit"
              disabled={!selectedNode || isBusy}>
              Add child
            </button>
          </form>
          <button
            type="button"
            className="button--danger"
            onClick={pruneSelectedNode}
            disabled={!selectedNode || isRootSelected || isBusy}
            title={
              isRootSelected
                ? "The starting idea stays. Delete the session from the home page instead."
                : undefined
            }>
            Delete branch
          </button>
        </div>
        {children}
      </div>
    </section>
  );
}
