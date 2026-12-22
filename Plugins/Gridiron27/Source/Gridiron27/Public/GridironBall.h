#pragma once

#include "CoreMinimal.h"
#include "Core/BallSim.h"
#include "GameFramework/Actor.h"
#include "GridironBall.generated.h"

class APawn;
class UStaticMeshComponent;

/** The football. Flight comes from Gridiron::FBallSim; this actor shows it and handles being carried. */
UCLASS()
class GRIDIRON27_API AGridironBall : public AActor
{
	GENERATED_BODY()

public:
	AGridironBall();

	virtual void Tick(float DeltaSeconds) override;

	/** Works for any pawn: uses a "hand_r" bone or socket if it has one, otherwise its side. */
	void PickUp(APawn* NewCarrier);

	/** Throws in the carrier's facing direction. Does nothing unless held. */
	void Throw();

	bool IsHeldBy(const APawn* Pawn) const;
	bool CanBePickedUp() const { return Sim.CanBePickedUp(); }
	Gridiron::EBallState GetState() const { return Sim.State; }

	UPROPERTY(EditAnywhere, Category = "Gridiron", meta = (Units = "cm/s"))
	double ThrowSpeed = 2000;

	UPROPERTY(EditAnywhere, Category = "Gridiron", meta = (Units = "deg"))
	double ThrowLoft = 25;

	/** Grip position relative to the hand bone. */
	UPROPERTY(EditAnywhere, Category = "Gridiron")
	FVector HandOffset = FVector(10, 4, 0);

protected:
	virtual void OnConstruction(const FTransform& Transform) override;

private:
	UPROPERTY(VisibleAnywhere, Category = "Gridiron")
	TObjectPtr<UStaticMeshComponent> Mesh;

	TWeakObjectPtr<APawn> Carrier;
	Gridiron::FBallSim Sim;
	double SpinDegrees = 0;
	uint32 ThrowCount = 0;
};
