// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IAgentRegistryAdapter {
    enum AgentStatus {
        Unregistered,
        Active,
        Suspended
    }

    struct AgentRecord {
        bytes32 agentId;
        AgentStatus status;
        string metadataURI;
        uint64 registeredAt;
    }

    function isRegisteredAgent(address agent) external view returns (bool);
    function agentIdOf(address agent) external view returns (bytes32);
    function getAgent(address agent) external view returns (AgentRecord memory);
}
