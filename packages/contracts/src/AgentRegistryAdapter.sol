// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IAgentRegistryAdapter} from "./interfaces/IAgentRegistryAdapter.sol";
import {Owned} from "./utils/Owned.sol";

contract AgentRegistryAdapter is IAgentRegistryAdapter, Owned {
    mapping(address => AgentRecord) private _agents;
    mapping(bytes32 => address) public agentAddressById;

    event AgentRegistered(address indexed agent, bytes32 indexed agentId, string metadataURI);
    event AgentMetadataUpdated(address indexed agent, string metadataURI);
    event AgentStatusUpdated(address indexed agent, AgentStatus status);

    error AgentAlreadyRegistered(address agent);
    error AgentIdAlreadyRegistered(bytes32 agentId, address agent);
    error AgentNotRegistered(address agent);
    error InvalidAgentId();
    error InvalidStatus();

    constructor(address initialOwner) Owned(initialOwner) {}

    function registerAgent(bytes32 agentId, string calldata metadataURI) external {
        _registerAgent(msg.sender, agentId, metadataURI);
    }

    function registerAgentFor(address agent, bytes32 agentId, string calldata metadataURI) external onlyOwner {
        _registerAgent(agent, agentId, metadataURI);
    }

    function updateMetadataURI(string calldata metadataURI) external {
        AgentRecord storage record = _agents[msg.sender];
        if (record.status == AgentStatus.Unregistered) {
            revert AgentNotRegistered(msg.sender);
        }

        record.metadataURI = metadataURI;
        emit AgentMetadataUpdated(msg.sender, metadataURI);
    }

    function setAgentStatus(address agent, AgentStatus status) external onlyOwner {
        AgentRecord storage record = _agents[agent];
        if (record.status == AgentStatus.Unregistered) {
            revert AgentNotRegistered(agent);
        }
        if (status == AgentStatus.Unregistered) {
            revert InvalidStatus();
        }

        record.status = status;
        emit AgentStatusUpdated(agent, status);
    }

    function isRegisteredAgent(address agent) external view override returns (bool) {
        return _agents[agent].status == AgentStatus.Active;
    }

    function agentIdOf(address agent) external view override returns (bytes32) {
        return _agents[agent].agentId;
    }

    function getAgent(address agent) external view override returns (AgentRecord memory) {
        return _agents[agent];
    }

    function _registerAgent(address agent, bytes32 agentId, string calldata metadataURI) private {
        if (agent == address(0)) {
            revert ZeroAddress();
        }
        if (agentId == bytes32(0)) {
            revert InvalidAgentId();
        }
        if (_agents[agent].status != AgentStatus.Unregistered) {
            revert AgentAlreadyRegistered(agent);
        }

        address existingAgent = agentAddressById[agentId];
        if (existingAgent != address(0)) {
            revert AgentIdAlreadyRegistered(agentId, existingAgent);
        }

        _agents[agent] = AgentRecord({
            agentId: agentId,
            status: AgentStatus.Active,
            metadataURI: metadataURI,
            registeredAt: uint64(block.timestamp)
        });
        agentAddressById[agentId] = agent;

        emit AgentRegistered(agent, agentId, metadataURI);
        emit AgentStatusUpdated(agent, AgentStatus.Active);
    }
}
